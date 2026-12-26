FROM caddy:2.10-alpine

COPY index.html README.md hkcoords.js /srv/
COPY js /srv/js
COPY assets /srv/assets

EXPOSE 3000

CMD ["caddy", "file-server", "--root", "/srv", "--listen", ":3000"]
