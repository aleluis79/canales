# syntax=docker/dockerfile:1

FROM node:22-alpine AS base
WORKDIR /app
RUN npm install -g pnpm@12.4.1

# Install every dependency (including Vite/Tailwind) and build the frontend.
FROM base AS build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build

# Production image: only runtime dependencies, the built frontend, the API and
# the sync scripts (so `pnpm sync:epg` can run in a one-off container).
FROM base AS runtime
ENV NODE_ENV=production
# ffmpeg is used to transcode MP2 audio to AAC for Android TV/Jellyfin clients
# that cannot decode the original audio (e.g. El Gourmet).
RUN apk add --no-cache ffmpeg
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --prod --frozen-lockfile && pnpm store prune
COPY --from=build /app/dist ./dist
COPY server ./server
COPY shared ./shared
COPY scripts ./scripts
COPY data ./data
COPY --chmod=755 docker/entrypoint.sh /usr/local/bin/canales-entrypoint
COPY --chmod=755 docker/epg-loop.sh /usr/local/bin/epg-loop

EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["canales-entrypoint"]
CMD ["pnpm", "start"]
