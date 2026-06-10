# syntax=docker/dockerfile:1

# Static site served by nginx. Single `release` stage (the name matters: CI
# builds with `--target release`, mirroring the budget repo). No build step —
# the app is plain HTML/CSS/ES modules, so we just copy and serve it.
FROM nginx:alpine AS release

# Static server config (root, try_files, MIME, gzip, security headers).
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf

# App content only — copied explicitly so nothing else (compose files, docker/,
# .git, …) ends up in the web root. The 54 MB CSV is kept out of data/ by
# .dockerignore.
COPY index.html style.css favicon.svg /usr/share/nginx/html/
COPY src /usr/share/nginx/html/src
COPY data /usr/share/nginx/html/data
COPY fonts /usr/share/nginx/html/fonts

EXPOSE 80
