import { serveStatic } from '@hono/node-server/serve-static';
import { createAgentRouter } from '@flue/runtime/routing';
import { Hono } from 'hono';
import { Assistant } from './agent/assistant.ts';
import { sendReplyMessage } from './tools/send_reply.ts';

const app = new Hono();

app.route('/agent/assistant', createAgentRouter(Assistant));

app.post('/gmail/send', async (c) => {
    if (!c.req.header('content-type')?.startsWith('application/json')) {
        return c.json({ error: 'Expected JSON.' }, 415);
    }
    try {
        await sendReplyMessage(await c.req.json());
        return c.json({ ok: true });
    } catch (e) {
        return c.json({ error: (e as Error).message }, 400);
    }
});

app.use('/*', serveStatic({ root: './static' }));

export default app;