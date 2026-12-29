import { readFile, writeFile } from 'node:fs/promises';

import * as v from 'valibot';



const API = 'https://gmail.googleapis.com/gmail/v1/users/me/messages';

const SETTINGS_FILE = 'auto-reply.json';

const PAGE_SIZE = 25;

const TIMEOUT_MS = 15000;



const settingsSchema = v.object({

    enabled: v.boolean(),

    enabledAt: v.optional(v.number()),

    senders: v.array(

        v.object({

            address: v.pipe(v.string(), v.trim(), v.toLowerCase(), v.regex(/^[^\s@,;<>]+@[^\s@,;<>]+$/)),

            mode: v.picklist(['draft', 'send']),
            addedAt: v.optional(v.number()),

        }),

    ),

});



export type Settings = v.InferOutput<typeof settingsSchema>;



export async function gmail(url: URL): Promise<any> {

    const token = process.env.GMAIL_ACCESS_TOKEN;

    if (!token) throw new Error('GMAIL_ACCESS_TOKEN is not set.');



    const res = await fetch(url, {

        headers: { Authorization: `Bearer ${token}` },

        signal: AbortSignal.timeout(TIMEOUT_MS),

    });

    if (res.status === 401) {

        throw new Error('Gmail token expired or invalid. Update GMAIL_ACCESS_TOKEN and restart the server.');

    }

    if (!res.ok) throw new Error(`Gmail request failed (${res.status}).`);

    return res.json();

}



export function addressOf(from: string): string {

    return (/<([^<>]*)>\s*$/.exec(from)?.[1] ?? from).trim().toLowerCase();

}



async function readEmail(id: string) {

    const url = new URL(`${API}/${id}`);

    url.searchParams.set('format', 'metadata');

    for (const header of ['From', 'Subject']) url.searchParams.append('metadataHeaders', header);

    const message = await gmail(url);



    const header = (name: string): string =>

        message.payload?.headers?.find((h: { name: string }) => h.name.toLowerCase() === name)?.value ?? '';

    const from = header('from');



    return {

        id,

        from,

        address: addressOf(from),

        subject: header('subject'),

        receivedAt: Number(message.internalDate),

    };

}



export async function listInbox(pageToken?: string) {

    const url = new URL(API);

    url.searchParams.set('labelIds', 'INBOX');

    url.searchParams.set('maxResults', String(PAGE_SIZE));

    if (pageToken) url.searchParams.set('pageToken', pageToken);



    const page = await gmail(url);

    const emails = await Promise.all((page.messages ?? []).map((m: { id: string }) => readEmail(m.id)));

    return { emails, nextPageToken: page.nextPageToken ?? null };

}



export async function readSettings(): Promise<Settings> {

    try {

        return v.parse(settingsSchema, JSON.parse(await readFile(SETTINGS_FILE, 'utf8')));

    } catch (e) {

        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { enabled: false, senders: [] };

        throw e;

    }

}



export async function saveSettings(input: unknown): Promise<Settings> {

    const settings = v.parse(settingsSchema, input);

    const previous = await readSettings();

    settings.enabledAt = settings.enabled ? (previous.enabledAt ?? Date.now()) : undefined;

    await writeFile(SETTINGS_FILE, JSON.stringify(settings, null, 2));

    return settings;

}