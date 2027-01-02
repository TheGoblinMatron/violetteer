FROM node:26-bookworm-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY prisma.config.ts ./
COPY prisma/schema.prisma prisma/database-url.ts ./prisma/
FROM base AS frontend
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY vite.config.ts index.html ./
COPY src ./src
COPY shared ./shared
COPY public ./public
COPY scripts/check-package.ts ./scripts/
RUN ./node_modules/.bin/vite build && node scripts/check-package.ts dist

FROM base AS release
# Keep the repository's install-script denylist. Only rebuild runtime dependencies.
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund \
    && npm rebuild --ignore-scripts=false @prisma/engines prisma \
    && ./node_modules/.bin/prisma generate \
    && node -e "require('sharp'); require('@prisma/client')" \
    && npm cache clean --force
COPY --from=frontend /app/dist ./dist
COPY prisma/migrations ./prisma/migrations
COPY shared ./shared
COPY server ./server
COPY deploy/with-db.sh ./deploy/with-db.sh
COPY deploy/grants.sql ./deploy/grants.sql
COPY deploy/migrate.mjs ./deploy/migrate.mjs
ARG RELEASE_SHA=local
ENV RELEASE_SHA=$RELEASE_SHA
ENV NODE_ENV=production PORT=8080
USER node
EXPOSE 8080
CMD ["sh", "deploy/with-db.sh", "serve"]
