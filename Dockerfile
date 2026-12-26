FROM caddy:2.10-alpine

COPY index.html README.md /srv/

EXPOSE 3000

CMD ["caddy", "file-server", "--root", "/srv", "--listen", ":3000"]
