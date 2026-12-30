FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY prisma.config.js ./
COPY prisma/schema.prisma prisma/database-url.js ./prisma/
# Keep the repository's install-script denylist. Only rebuild runtime dependencies.
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund \
    && npm rebuild --ignore-scripts=false @prisma/engines prisma \
    && ./node_modules/.bin/prisma generate \
    && node -e "require('sharp'); require('@prisma/client')" \
    && npm cache clean --force
COPY prisma/migrations ./prisma/migrations
COPY shared ./shared
COPY server ./server
COPY deploy/with-db.sh ./deploy/with-db.sh
ENV NODE_ENV=production PORT=8080
USER node
EXPOSE 8080
CMD ["sh", "deploy/with-db.sh", "node", "server/index.js"]
