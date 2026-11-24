#!/usr/bin/env bash
# Deploy SkyProperty API on DigitalOcean (run on the VPS).
#
# Manual usage (after SSH):
#   cd /root/server-skyproperty && bash scripts/deploy.sh
#
# Optional env overrides:
#   APP_DIR=/root/server-skyproperty BRANCH=main PM2_ID=property-server bash scripts/deploy.sh

set -euo pipefail

APP_DIR="${APP_DIR:-/root/server-skyproperty}"
BRANCH="${BRANCH:-main}"
PM2_ID="${PM2_ID:-property-server}"

echo "==> [server] Deploy started at $(date -u +"%Y-%m-%dT%H:%M:%SZ")"
cd "$APP_DIR"

echo "==> [server] git pull origin ${BRANCH}"
git fetch origin
git pull origin "$BRANCH"

echo "==> [server] npm install"
if [ -f package-lock.json ]; then
  npm ci
else
  npm i
fi

echo "==> [server] validate DATABASE_URL"
node scripts/validate-database-url.js

echo "==> [server] prisma generate + db push"
npx prisma generate
npx prisma db push

echo "==> [server] build"
npm run build

echo "==> [server] pm2 restart ${PM2_ID}"
pm2 restart "$PM2_ID" --update-env
pm2 status "$PM2_ID"

echo "==> [server] Deploy complete"
