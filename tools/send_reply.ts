// tools/send_reply.ts
import { defineTool } from '@flue/runtime';
import * as v from 'valibot';

export const sendGmailReply = defineTool({
    name: 'send_gmail_reply',
    description:
        'Send a reply to an existing Gmail thread using the Gmail REST API. ' +
        'Only call this after the user has explicitly confirmed the recipient, subject, and body.',
    input: v.object({
        to: v.string(),
        subject: v.string(),
        body: v.string(),
        threadId: v.string(),
        inReplyTo: v.optional(v.string()),
    }),
    async run({ data }) {
        const { to, subject, body, threadId, inReplyTo } = data;

        const token = process.env.GMAIL_ACCESS_TOKEN;
        if (!token) {
            throw new Error('GMAIL_ACCESS_TOKEN is not set.');
        }

        const formattedSubject = subject.toLowerCase().startsWith('re:')
            ? subject
            : `Re: ${subject}`;

        const headers = [
            `To: ${to}`,
            `Subject: ${formattedSubject}`,
            'Content-Type: text/plain; charset="utf-8"',
            'MIME-Version: 1.0',
        ];

        // only use it if it looks like a real Message-ID
        if (inReplyTo?.includes('@')) {
            headers.push(`In-Reply-To: ${inReplyTo}`);
            headers.push(`References: ${inReplyTo}`);
        }

        const rawMessage = [...headers, '', body].join('\r\n');
        const raw = Buffer.from(rawMessage).toString('base64url');

        const res = await fetch(
            'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
            {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${token}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({ raw, threadId }),
            },
        );

        if (!res.ok) {
            const errorText = await res.text();
            throw new Error(`Gmail API send failed (${res.status}): ${errorText}`);
        }

        return 'Reply sent successfully. Do not send it again.';
    },
});