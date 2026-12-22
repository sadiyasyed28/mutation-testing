import { createPatrolServer } from './server.js';

const port = Number(process.env.PORT ?? 4100);
const host = process.env.HOST ?? '127.0.0.1';
const dbPath = process.env.DB_PATH ?? 'data/patrol-runs.sqlite';
const corsOrigin = process.env.CORS_ORIGIN ?? 'http://localhost:5173';
const apiToken = process.env.PATROL_API_TOKEN;

if (!apiToken || apiToken.trim().length < 16) {
  console.error('Refusing to start: PATROL_API_TOKEN must be set (minimum 16 characters).');
  process.exit(1);
}

const { server } = createPatrolServer({ dbPath, corsOrigin, apiToken: apiToken.trim() });

server.listen(port, host, () => {
  console.log(`Night Patrol API listening on http://${host}:${port} (CORS: ${corsOrigin})`);
});
