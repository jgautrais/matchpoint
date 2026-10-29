# syntax=docker/dockerfile:1

# Static site served by nginx. The final stage is `release` (the name matters:
# CI builds with `--target release`, mirroring the budget repo).

# Cache-busting pass: scripts/build.mjs copies the site into dist/ with the
# stylesheet and the module folder renamed by content hash (see that script).
# No dependencies — plain Node.
FROM node:24-alpine AS build
WORKDIR /app
# App content only — copied explicitly so nothing else (compose files, docker/,
# .git, …) ends up in the web root. The 54 MB CSV is kept out of data/ by
# .dockerignore.
COPY index.html style.css favicon.svg ./
COPY src src
COPY data data
COPY fonts fonts
COPY scripts/build.mjs scripts/build.mjs
RUN node scripts/build.mjs

FROM nginx:alpine AS release

# Static server config (root, try_files, MIME, gzip, cache, security headers).
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf

COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 80
