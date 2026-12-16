# syntax=docker/dockerfile:1
# PromptOS web image: builds the React SPA, then serves it with Caddy, which also
# reverse-proxies /api to the FastAPI service. Build context: the repository root.
#   docker build -f apps/web/Dockerfile -t promptos-web:local .

FROM node:24-alpine AS build
WORKDIR /repo

# Install dependencies first so this layer is cached until the lockfile changes.
COPY package.json package-lock.json .npmrc ./
COPY apps/web/package.json apps/web/
RUN npm ci --no-audit --no-fund

COPY apps/web apps/web
RUN npm run build --workspace @promptos/web \
 && find apps/web/dist -name '*.map' -delete

FROM caddy:2-alpine
COPY infrastructure/caddy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /repo/apps/web/dist /srv
EXPOSE 80 443
