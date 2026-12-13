# Build context is the repo root (pnpm workspace). See docker-compose.yml.
FROM node:24-slim AS build
RUN npm install -g pnpm@10.30.1
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY shared/package.json shared/
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN pnpm install --frozen-lockfile --filter frontend...
COPY shared shared
COPY frontend frontend
RUN pnpm --filter frontend build

FROM nginx:1.29-alpine
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/frontend/dist /usr/share/nginx/html
EXPOSE 80
