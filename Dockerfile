FROM caddy:2.10-alpine

COPY Caddyfile /etc/caddy/Caddyfile
COPY index.html manifest.webmanifest favicon.ico /srv/
COPY js /srv/js
COPY assets /srv/assets
COPY .well-known /srv/.well-known

EXPOSE 3000

CMD ["caddy", "run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"]
