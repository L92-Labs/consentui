FROM node:24-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY server/auth.mjs server/tracker-domain.mjs server/
RUN ./node_modules/.bin/esbuild server/tracker-domain.mjs --bundle --platform=node --format=esm --outfile=tracker-domain.mjs
RUN ./node_modules/.bin/esbuild server/auth.mjs --bundle --platform=node --format=esm --outfile=auth.mjs

FROM node:24-alpine
WORKDIR /app
COPY server server
COPY --from=build /app/tracker-domain.mjs server/tracker-domain.mjs
COPY --from=build /app/auth.mjs server/auth.mjs
COPY public public
COPY docs docs
RUN mkdir /data && chown node:node /data
USER node
ENV HOST=0.0.0.0 DB_PATH=/data/consentui.sqlite
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD node -e "fetch('http://127.0.0.1:8787/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
VOLUME /data
CMD ["node","server/local.mjs"]
