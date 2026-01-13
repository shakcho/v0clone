import 'dotenv/config';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { logger } from 'hono/logger';
import { prettyJSON } from 'hono/pretty-json';
import { projects, dataSources, generations, deployments, preview, chat } from './routes';
import { initializePreviewSystem } from './services/preview/docker-preview';
import { logger as log, initializeLogging } from './lib/logger';

const app = new Hono();

const PORT = parseInt(process.env.PORT || '7333', 10);
const WEB_PORT = parseInt(process.env.WEB_PORT || '7330', 10);

// Middleware
app.use('*', logger());
app.use('*', prettyJSON());
app.use('*', cors({
  origin: [
    `http://localhost:${WEB_PORT}`,
    'http://localhost:3000', // fallback
    'http://localhost:7330',
  ],
  credentials: true,
  allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowHeaders: ['Content-Type', 'Authorization', 'Accept'],
  exposeHeaders: ['Content-Type', 'Content-Disposition'],
}));

// Health check
app.get('/', (c) => {
  return c.json({
    name: 'v0 Clone API',
    version: '1.0.0',
    status: 'healthy',
  });
});

app.get('/health', (c) => {
  return c.json({ status: 'ok' });
});

// Mount routes
app.route('/api/projects', projects);
app.route('/api/data-sources', dataSources);
app.route('/api/generations', generations);
app.route('/api/deployments', deployments);
app.route('/api/preview', preview);
app.route('/api/chat', chat);

// Error handling
app.onError((err, c) => {
  log.error({ err, path: c.req.path }, 'Server error');
  return c.json({
    error: err.message || 'Internal server error',
  }, 500);
});

// 404 handler
app.notFound((c) => {
  return c.json({
    error: 'Not found',
    path: c.req.path,
  }, 404);
});

// Start the server using Node.js
async function start() {
  // Initialize logging first
  await initializeLogging();
  
  serve({
    fetch: app.fetch,
    port: PORT,
  }, (info) => {
    log.info({ port: info.port }, '🚀 v0 Clone API running');
    
    // Initialize preview system (cleanup orphaned processes and directories)
    initializePreviewSystem().catch(err => {
      log.error({ err }, 'Failed to initialize preview system');
    });
  });
}

start().catch(err => {
  // Can't use pino here as it might not be initialized yet
  process.stderr.write(`Failed to start server: ${err instanceof Error ? err.message : err}\n`);
  process.exit(1);
});

