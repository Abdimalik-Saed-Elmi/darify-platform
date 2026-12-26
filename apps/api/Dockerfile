# syntax=docker/dockerfile:1
# The API. Build from the repository root:
#
#   docker build -f apps/api/Dockerfile -t darify-api .
#
# deploy/DEPLOYMENT.md says how it is run. The steps are those of deploy/release.sh.
# Pinned by digest: the same image on every machine. Dependabot proposes the new one each week (.github/dependabot.yml).
ARG NODE_IMAGE=node:22-bookworm-slim@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e

FROM ${NODE_IMAGE} AS base
# Chrome is not downloaded during the install: the runtime stage brings the system's own.
ENV CI=1 PUPPETEER_SKIP_DOWNLOAD=1 CHECKPOINT_DISABLE=1
# Prisma generates its engine for the OpenSSL it finds.
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl \
 && rm -rf /var/lib/apt/lists/*
RUN npm install --global pnpm@9.15.4 && pnpm config set store-dir /pnpm/store
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/api/package.json apps/api/
COPY apps/api/patches apps/api/patches

# What the API runs on: its own packages only, and both Prisma clients.
FROM base AS deps
RUN --mount=type=cache,id=darify-pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --prod=false --filter skyproperty-backend
COPY apps/api/prisma apps/api/prisma
COPY apps/api/scripts/postgres-boot/assert-postgres-client.js apps/api/scripts/postgres-boot/
WORKDIR /repo/apps/api
RUN pnpm exec prisma generate \
 && pnpm exec prisma generate --schema prisma/schema.postgres.prisma \
 && node scripts/postgres-boot/assert-postgres-client.js >/dev/null

FROM deps AS build
COPY apps/api /repo/apps/api
RUN pnpm run build

FROM ${NODE_IMAGE} AS runtime
# 1 brings Chromium, which WhatsApp Web messages need. 0 leaves it out: a smaller image, and those messages fail.
ARG WITH_CHROMIUM=1
# pg_dump and pg_restore of PostgreSQL 16 and ssh are for scripts/install/backup.js; Debian's own pg_dump is version 15.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates openssl postgresql-common \
 && /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y \
 && apt-get install -y --no-install-recommends postgresql-client-16 openssh-client \
 && if [ "$WITH_CHROMIUM" = "1" ]; then apt-get install -y --no-install-recommends chromium; fi \
 && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production \
    SUKAAN_DB=postgres \
    PORT=4000 \
    CHECKPOINT_DISABLE=1 \
    PUPPETEER_SKIP_DOWNLOAD=1 \
    PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium
WORKDIR /app
# Root owns the program; the user it runs as can read it and not change it.
COPY --from=deps /repo/node_modules ./node_modules
COPY --from=deps /repo/apps/api/node_modules ./apps/api/node_modules
COPY apps/api/package.json ./apps/api/
COPY apps/api/prisma ./apps/api/prisma
COPY apps/api/scripts/install ./apps/api/scripts/install
COPY apps/api/assets ./apps/api/assets
COPY --from=build /repo/apps/api/dist ./apps/api/dist
WORKDIR /app/apps/api
# What the user it runs as may write: the WhatsApp Web sessions, the backups, and the key that copies them elsewhere.
# Mount a volume on each to keep it.
RUN install -d -o node -g node -m 700 .wwebjs_auth /backups /home/node/.ssh
USER node
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=5s --start-period=60s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/health/ready').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
# As the systemd service does: it does not start on a database that is behind or ahead of this version.
CMD ["sh", "-c", "node scripts/install/migrate.js --status && exec node dist/index.js"]
