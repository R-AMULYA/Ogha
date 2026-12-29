import { serveStatic } from '@hono/node-server/serve-static';
import { createAgentRouter } from '@flue/runtime/routing';
import { Hono } from 'hono';
import { Assistant } from './agent/assistant.ts';
import { listInbox, readSettings, saveSettings } from './tools/inbox.ts';
import { sendReplyMessage } from './tools/send_reply.ts';
import { readLog, replyNow, startWatcher } from './tools/watcher.ts';

const app = new Hono();

startWatcher();

app.route('/agent/assistant', createAgentRouter(Assistant));

app.use('/gmail/*', requireJson);
app.use('/auto/*', requireJson);

async function requireJson(c: any, next: () => Promise<void>) {
    if (c.req.method !== 'GET' && !c.req.header('content-type')?.startsWith('application/json')) {
        return c.json({ error: 'Expected JSON.' }, 415);
    }
    await next();
}

app.onError((e, c) => c.json({ error: e.message }, 400));

app.post('/gmail/send', async (c) => {
    await sendReplyMessage(await c.req.json());
    return c.json({ ok: true });
});

app.get('/auto/emails', async (c) => c.json(await listInbox(c.req.query('pageToken'))));

app.get('/auto/settings', async (c) => c.json(await readSettings()));

app.put('/auto/settings', async (c) => c.json(await saveSettings(await c.req.json())));

app.post('/auto/reply-now', async (c) => {
    const { id } = await c.req.json();
    if (typeof id !== 'string' || !/^[A-Za-z0-9]+$/.test(id)) return c.json({ error: 'Invalid email id.' }, 400);
    await replyNow(id);
    return c.json({ ok: true });
});

app.get('/auto/log', async (c) => c.json(await readLog()));

app.use('/*', serveStatic({ root: './static' }));

export default app;