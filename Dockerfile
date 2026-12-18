FROM node:24-alpine
WORKDIR /app
COPY server server
COPY public public
RUN mkdir /data && chown node:node /data
USER node
ENV HOST=0.0.0.0 DB_PATH=/data/consentui.sqlite
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD node -e "fetch('http://127.0.0.1:8787/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
VOLUME /data
CMD ["node","server/local.mjs"]
