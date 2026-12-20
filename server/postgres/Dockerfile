FROM node:24-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY server/auth.mjs server/tracker-domain.mjs server/
RUN ./node_modules/.bin/esbuild server/tracker-domain.mjs --bundle --platform=node --format=esm --outfile=tracker-domain.mjs
RUN ./node_modules/.bin/esbuild server/auth.mjs --bundle --platform=node --format=esm --outfile=auth.mjs
COPY server/postgres/package*.json server/postgres/
RUN npm ci --prefix server/postgres --ignore-scripts --no-audit --no-fund

FROM node:24-alpine
WORKDIR /app
COPY server/*.mjs server/assistant.sql server/
COPY --from=build /app/tracker-domain.mjs server/tracker-domain.mjs
COPY --from=build /app/auth.mjs server/auth.mjs
COPY --from=build /app/server/postgres server/postgres
COPY server/postgres/primary.mjs server/postgres/database.mjs server/postgres/native.sql server/postgres/
COPY public public
USER node
ENV HOST=0.0.0.0 PORT=8787
EXPOSE 8787
CMD ["node","server/postgres/primary.mjs"]
