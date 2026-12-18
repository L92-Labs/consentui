FROM node:24-alpine
WORKDIR /app
COPY server server
COPY public public
RUN mkdir /data && chown node:node /data
USER node
ENV HOST=0.0.0.0 DB_PATH=/data/consentui.sqlite
EXPOSE 8787
VOLUME /data
CMD ["node","server/local.mjs"]
