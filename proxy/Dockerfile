# Build context is the repo root (needs both frontend/ and proxy/) — see
# docker-compose.yml. Builds the frontend, then serves it (plus reverse-proxies
# /api/* to the backend) from a single Caddy container instead of a separate
# nginx/frontend container.
FROM node:20-alpine AS frontend-build
WORKDIR /src
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM caddy:2-alpine
COPY proxy/Caddyfile /etc/caddy/Caddyfile
COPY --from=frontend-build /src/dist /srv/frontend
