# Build context is the repo root (pnpm workspace). See docker-compose.yml.
FROM node:24-slim
# Prisma's migration engine needs OpenSSL.
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
RUN npm install -g pnpm@10.30.1
WORKDIR /app

# Manifests first so dependency install is cached between code changes.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY shared/package.json shared/
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN pnpm install --frozen-lockfile --filter backend...

COPY shared shared
COPY backend backend
RUN pnpm --filter backend build && chown -R node:node /app

USER node
WORKDIR /app/backend
ENV NODE_ENV=production PORT=4000
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s CMD node -e "fetch('http://localhost:4000/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
# Apply pending migrations, then start. The admin account is created/updated from ADMIN_EMAIL/ADMIN_PASSWORD on start.
CMD ["sh", "-c", "pnpm exec prisma migrate deploy && exec pnpm exec tsx src/index.ts"]
