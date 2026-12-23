import { createPatrolServer } from './server.js';

const port = Number(process.env.PORT ?? 4100);
const host = process.env.HOST ?? '127.0.0.1';
const dbPath = process.env.DB_PATH ?? 'data/patrol-runs.sqlite';
const corsOrigin = process.env.CORS_ORIGIN ?? 'http://localhost:5173';
const apiToken = process.env.PATROL_API_TOKEN;

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error(JSON.stringify({ event: 'startup_error', reason: 'PORT must be an integer between 1 and 65535' }));
  process.exit(1);
}

if (!apiToken || apiToken.trim().length < 16) {
  console.error(JSON.stringify({ event: 'startup_error', reason: 'PATROL_API_TOKEN must be set (minimum 16 characters)' }));
  process.exit(1);
}

const { server, store } = createPatrolServer({ dbPath, corsOrigin, apiToken: apiToken.trim() });

let shuttingDown = false;
const shutdown = (signal: string) => {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(JSON.stringify({ event: 'shutdown_started', signal, timestamp: new Date().toISOString() }));
  server.close(() => {
    try {
      store.close();
    } catch {
      // Store may already be closed.
    }
    console.log(JSON.stringify({ event: 'shutdown_completed', timestamp: new Date().toISOString() }));
    process.exit(0);
  });
  setTimeout(() => {
    console.error(JSON.stringify({ event: 'shutdown_forced', timestamp: new Date().toISOString() }));
    process.exit(1);
  }, 10_000).unref();
};

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

server.listen(port, host, () => {
  console.log(
    JSON.stringify({
      event: 'server_started',
      url: `http://${host}:${port}`,
      corsOrigin,
      dbPath,
      timestamp: new Date().toISOString(),
    })
  );
});
