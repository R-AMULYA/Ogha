import { defineTool } from '@flue/runtime';
import * as v from 'valibot';
import { fail, ok } from './result.ts';

const SEND_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';
const DRAFT_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/drafts';
const TIMEOUT_MS = 15000;

const singleLine = v.pipe(v.string(), v.trim(), v.regex(/^[^\r\n]*$/, 'Line breaks are not allowed.'));

const address = v.pipe(
    singleLine,
    v.transform((value) => /<([^<>]*)>\s*$/.exec(value)?.[1] ?? value),
    v.regex(/^[^\s@,;<>]+@[^\s@,;<>]+$/, 'Give exactly one email address.'),
);

const reply = v.object({
    to: address,
    subject: singleLine,
    body: v.pipe(v.string(), v.minLength(1, 'The body is empty.')),
    threadId: v.pipe(singleLine, v.minLength(1, 'threadId is missing.')),
    inReplyTo: v.optional(singleLine),
});

function withPrefix(subject: string): string {
    return subject.toLowerCase().startsWith('re:') ? subject : `Re: ${subject}`;
}

function encodeHeader(value: string): string {
    if (/^[\x20-\x7e]*$/.test(value)) return value;
    const chunks: string[] = [];
    let chunk = '';
    for (const char of value) {
        if (Buffer.byteLength(chunk + char) > 45) {
            chunks.push(chunk);
            chunk = '';
        }
        chunk += char;
    }
    if (chunk) chunks.push(chunk);
    return chunks.map((part) => `=?UTF-8?B?${Buffer.from(part).toString('base64')}?=`).join('\r\n ');
}

async function postReply(input: unknown, draft: boolean, automatic: boolean): Promise<void> {
    const { to, subject, body, threadId, inReplyTo } = v.parse(reply, input);

    const token = process.env.GMAIL_ACCESS_TOKEN;
    if (!token) throw new Error('GMAIL_ACCESS_TOKEN is not set.');

    const headers = [
        `To: ${to}`,
        `Subject: ${encodeHeader(withPrefix(subject))}`,
        'MIME-Version: 1.0',
        'Content-Type: text/plain; charset="utf-8"',
        'Content-Transfer-Encoding: base64',
    ];

    if (automatic) headers.push('Auto-Submitted: auto-replied');
    if (inReplyTo?.includes('@')) {
        headers.push(`In-Reply-To: ${inReplyTo}`);
        headers.push(`References: ${inReplyTo}`);
    }

    const encodedBody = Buffer.from(body).toString('base64').replace(/.{76}/g, '$&\r\n');
    const raw = Buffer.from([...headers, '', encodedBody].join('\r\n')).toString('base64url');

    const res = await fetch(draft ? DRAFT_URL : SEND_URL, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(draft ? { message: { raw, threadId } } : { raw, threadId }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
    });

    if (!res.ok) {
        throw new Error(`Gmail API request failed (${res.status}): ${await res.text()}`);
    }
}
export async function sendReplyMessage(input: unknown, options: { automatic?: boolean } = {}): Promise<void> {

    await postReply(input, false, options.automatic ?? false);

}



export async function createDraftMessage(input: unknown, options: { automatic?: boolean } = {}): Promise<void> {

    await postReply(input, true, options.automatic ?? false);

}

export const proposeGmailReply = defineTool({
    name: 'propose_gmail_reply',
    description:
        'Show the user a reply to an existing Gmail thread for review. This does not send anything. ' +
        'The user sends or cancels it with the buttons on the card.',
    input: v.object({
        to: v.string(),
        subject: v.string(),
        body: v.string(),
        threadId: v.string(),
        inReplyTo: v.optional(v.string()),
    }),
    async run({ data }) {
        const parsed = v.safeParse(reply, data);
        if (!parsed.success) {
            return fail({ error: 'bad_arguments', message: parsed.issues.map((issue) => issue.message).join(' ') });
        }
        return ok({
            status: 'awaiting_confirmation',
            ...parsed.output,
            subject: withPrefix(parsed.output.subject),
        });
    },
});