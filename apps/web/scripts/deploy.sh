#!/usr/bin/env bash
# Deploy SkyProperty frontend on DigitalOcean (run on the VPS).
#
# Manual usage (after SSH):
#   cd /root/fr-skyproperty && bash scripts/deploy.sh
#
# Optional env overrides:
#   APP_DIR=/root/fr-skyproperty BRANCH=main PM2_ID=property bash scripts/deploy.sh

set -euo pipefail

APP_DIR="${APP_DIR:-/root/fr-skyproperty}"
BRANCH="${BRANCH:-main}"
PM2_ID="${PM2_ID:-property}"

echo "==> [frontend] Deploy started at $(date -u +"%Y-%m-%dT%H:%M:%SZ")"
cd "$APP_DIR"

echo "==> [frontend] git pull origin ${BRANCH}"
git fetch origin
git pull origin "$BRANCH"

echo "==> [frontend] npm install"
if [ -f package-lock.json ]; then
  npm ci
else
  npm i
fi

echo "==> [frontend] build"
npm run build

echo "==> [frontend] pm2 restart ${PM2_ID}"
pm2 restart "$PM2_ID" --update-env
pm2 status "$PM2_ID"

echo "==> [frontend] Deploy complete"
