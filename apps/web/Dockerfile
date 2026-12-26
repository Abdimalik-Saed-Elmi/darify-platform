# syntax=docker/dockerfile:1
# The website. Build from the repository root:
#
#   docker build -f apps/web/Dockerfile -t darify-web \
#     --build-arg NEXT_PUBLIC_API_URL=https://api.example.com \
#     --build-arg NEXT_PUBLIC_APP_URL=https://app.example.com .
#
# The NEXT_PUBLIC_ addresses are written into the pages when they are built: another address means another build.
# Pinned by digest: the same image on every machine. Dependabot proposes the new one each week (.github/dependabot.yml).
ARG NODE_IMAGE=node:22-bookworm-slim@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e

FROM ${NODE_IMAGE} AS build
ENV CI=1 PUPPETEER_SKIP_DOWNLOAD=1 NEXT_TELEMETRY_DISABLED=1
RUN npm install --global pnpm@9.15.4 && pnpm config set store-dir /pnpm/store
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/web/package.json apps/web/
RUN --mount=type=cache,id=darify-pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --prod=false --filter frontend
COPY apps/web apps/web
WORKDIR /repo/apps/web
ARG NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_APP_URL
ARG NEXT_PUBLIC_MAP_TILE_URL=
# 1 leaves the type check out of the build (about half its time). Only where CI has type-checked the same commit.
ARG SKIP_TS_BUILD_CHECK=
RUN test -n "$NEXT_PUBLIC_API_URL" || { echo "NEXT_PUBLIC_API_URL is not set: --build-arg NEXT_PUBLIC_API_URL=..." >&2; exit 1; }
RUN NODE_ENV=production \
    NEXT_PUBLIC_API_URL="$NEXT_PUBLIC_API_URL" \
    NEXT_PUBLIC_APP_URL="$NEXT_PUBLIC_APP_URL" \
    NEXT_PUBLIC_MAP_TILE_URL="$NEXT_PUBLIC_MAP_TILE_URL" \
    SKIP_TS_BUILD_CHECK="$SKIP_TS_BUILD_CHECK" \
    node node_modules/next/dist/bin/next build \
 && rm -rf .next/cache

FROM ${NODE_IMAGE} AS runtime
# 1 brings Chromium, which the two PDF routes (tickets, booking confirmation) need. 0 leaves it out.
ARG WITH_CHROMIUM=1
RUN if [ "$WITH_CHROMIUM" = "1" ]; then \
      apt-get update \
   && apt-get install -y --no-install-recommends chromium \
   && rm -rf /var/lib/apt/lists/*; \
    fi
ENV NODE_ENV=production \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    NEXT_TELEMETRY_DISABLED=1 \
    PUPPETEER_SKIP_DOWNLOAD=1 \
    PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium
WORKDIR /app
COPY --from=build /repo/node_modules ./node_modules
COPY --from=build /repo/pnpm-workspace.yaml ./
COPY --from=build /repo/apps/web/node_modules ./apps/web/node_modules
COPY --from=build /repo/apps/web/package.json /repo/apps/web/next.config.ts ./apps/web/
COPY --from=build /repo/apps/web/public ./apps/web/public
COPY --from=build /repo/apps/web/.next ./apps/web/.next
WORKDIR /app/apps/web
# Next writes its image cache here; nothing else in the image can be changed by the user it runs as.
RUN install -d -o node -g node .next/cache
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=60s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/auth/sign-in').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "node_modules/next/dist/bin/next", "start"]
