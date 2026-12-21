import { createPatrolServer } from './server.js';

const port = Number(process.env.PORT ?? 4100);
const host = process.env.HOST ?? '127.0.0.1';
const dbPath = process.env.DB_PATH ?? 'data/patrol-runs.sqlite';
const corsOrigin = process.env.CORS_ORIGIN ?? 'http://localhost:5173';

const { server } = createPatrolServer({ dbPath, corsOrigin });

server.listen(port, host, () => {
  console.log(`Night Patrol API listening on http://${host}:${port} (CORS: ${corsOrigin})`);
});
