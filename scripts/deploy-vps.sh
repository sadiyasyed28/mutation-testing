#!/usr/bin/env bash
set -euo pipefail

# Night Patrol VPS Deployment Script (Ubuntu 24.04 LTS)
# Preserves ./data (SQLite database and Omega checkpoints).

APP_DIR="${APP_DIR:-/opt/night-patrol}"
BRANCH="${BRANCH:-main}"

cd "$APP_DIR"

if [ ! -f .env ]; then
  echo "ERROR: .env file not found in $APP_DIR" >&2
  exit 1
fi

mkdir -p data/checkpoints

echo "Pulling latest $BRANCH..."
git fetch origin "$BRANCH"
git checkout "$BRANCH"
git pull --ff-only origin "$BRANCH"

echo "Ensuring sandbox image is available..."
docker pull node:22-alpine

echo "Building and restarting Night Patrol API (persistent ./data preserved)..."
docker compose up -d --build --remove-orphans

echo "Waiting for health check..."
for i in $(seq 1 15); do
  if curl -fsS http://127.0.0.1:4100/health >/dev/null; then
    echo "HEALTHY: Night Patrol API is responding on 127.0.0.1:4100"
    exit 0
  fi
  sleep 2
done

echo "ERROR: Health check did not pass within 30s" >&2
docker compose logs --tail=50
exit 1
