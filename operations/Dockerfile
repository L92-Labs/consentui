# Build from the repository root: docker build -f operations/Dockerfile -t consentui-qa-worker .
FROM node:24-bookworm-slim
WORKDIR /app
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/chromium NODE_ENV=production
COPY package*.json ./
RUN npm ci --include=dev --ignore-scripts --no-audit --no-fund && \
    ./node_modules/.bin/playwright install --with-deps chromium --only-shell && \
    rm -rf /var/lib/apt/lists/* /root/.npm
COPY operations/package*.json ./operations/
RUN cd operations && npm ci --omit=dev --no-audit --no-fund && rm -rf /root/.npm
COPY public/assistant.js public/index.js public/signals.js public/catalog19.js public/catalog20.js ./public/
COPY docs ./docs/
COPY server/check-reports.sql server/assistant.sql server/tracker-domain.mjs server/assistant.mjs server/check-controls.mjs server/check-guidance.mjs server/smart-router.mjs server/router-prices.mjs server/check-partial.mjs server/check-api.mjs server/check-woptimo.mjs server/check-hotel.mjs server/check-actions.mjs server/check-browser.mjs server/check-node.mjs ./server/
COPY tools/check-matrix.mjs ./tools/
COPY operations/*.mjs operations/schema.sql ./operations/
USER node
# No EXPOSE: the worker opens no port. Run as a Cloud Run job or worker pool.
ENTRYPOINT ["node","operations/cli.mjs"]
CMD ["worker"]
