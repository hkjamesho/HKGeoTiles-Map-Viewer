FROM caddy:2.10-alpine

COPY Caddyfile /etc/caddy/Caddyfile
COPY index.html manifest.webmanifest favicon.ico favicon.png /srv/
COPY js /srv/js
COPY assets /srv/assets

EXPOSE 3000

CMD ["caddy", "run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"]
