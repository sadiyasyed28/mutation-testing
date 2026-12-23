#!/usr/bin/env bash
set -euo pipefail

# Night Patrol Backup Script (SQLite + Omega checkpoints)
APP_DIR="${APP_DIR:-/opt/night-patrol}"
BACKUP_DIR="${BACKUP_DIR:-/opt/night-patrol-backups}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"

mkdir -p "$BACKUP_DIR"

if [ -d "$APP_DIR/data" ]; then
  tar -czf "$BACKUP_DIR/night-patrol-data-$STAMP.tar.gz" -C "$APP_DIR" data
  echo "Backup created: $BACKUP_DIR/night-patrol-data-$STAMP.tar.gz"
else
  echo "ERROR: $APP_DIR/data does not exist" >&2
  exit 1
fi
