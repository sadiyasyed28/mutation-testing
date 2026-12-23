# Night Patrol Backend Deployment Guide

Night Patrol requires **persistent disk storage** (`data/patrol-runs.sqlite` and `data/checkpoints/`) and **Docker Engine** access (for `repo-prep.ts`, `docker-stryker.ts`, and `DockerSandboxRunner`). Do not deploy to serverless functions or ephemeral containers without persistent volumes.

## Option 1: Linux VM / VPS (Docker Compose + Caddy)

1. Install Docker Engine, Docker Compose, Git, and Caddy on a persistent Linux VM.
2. Clone the repository and copy `.env.example` to `.env` (never commit `.env`):
   ```sh
   git clone https://github.com/sadiyasyed28/mutation-testing.git
   cd mutation-testing
   cp .env.example .env
   ```
3. Fill in `PATROL_API_TOKEN` (16+ random characters) and verify `CORS_ORIGIN=https://mutation-testing-frontend.vercel.app`.
4. Pull the sandbox image:
   ```sh
   docker pull node:22-alpine
   ```
5. Start the API:
   ```sh
   docker compose up -d --build
   ```
6. Point Caddy at your domain using `Caddyfile` (`api.example.com -> 127.0.0.1:4100`) and verify:
   ```sh
   curl https://api.example.com/health
   ```

## Option 2: Windows Host Behind a Named Cloudflare Tunnel

1. Install `cloudflared` and authenticate once: `cloudflared tunnel login`.
2. Create a named tunnel: `cloudflared tunnel create night-patrol`.
3. Route a DNS hostname to it: `cloudflared tunnel route dns night-patrol api.example.com`.
4. Start the backend locally (`node dist/api/main.js`) with `PATROL_API_TOKEN`, `CORS_ORIGIN=https://mutation-testing-frontend.vercel.app`, `MAX_CONCURRENT_RUNS=1`, and `TIRION_*` env vars.
5. Run the tunnel: `cloudflared tunnel run --url http://127.0.0.1:4100 night-patrol`.
6. Set `VITE_API_BASE_URL=https://api.example.com` in Vercel (`mutation-testing-frontend`). Never put `PATROL_API_TOKEN` in Vercel.
