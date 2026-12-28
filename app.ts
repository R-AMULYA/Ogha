import { serveStatic } from '@hono/node-server/serve-static';
import { createAgentRouter } from '@flue/runtime/routing';
import { Hono } from 'hono';
import { Assistant } from './agent/assistant.ts';

const app = new Hono();

app.route('/agent/assistant', createAgentRouter(Assistant));

app.use('/*', serveStatic({ root: './static' }));

export default app;