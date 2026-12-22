# Build the same website and Worker API for a standalone Linux host.
FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY index.html tsconfig*.json vite.config.ts tailwind.config.js postcss.config.js ./
COPY src ./src
COPY shared ./shared
COPY worker ./worker
COPY public ./public
COPY deploy/oracle ./deploy/oracle
RUN npm run build && ./node_modules/.bin/esbuild worker/index.ts --bundle --platform=node --format=esm --target=node24 --alias:cloudflare:workers=./deploy/oracle/durable-object.mjs --outfile=deploy/oracle/worker.mjs

FROM node:24-bookworm-slim
WORKDIR /app
COPY --from=build --chown=node:node /app/dist /app/dist
COPY --from=build --chown=node:node /app/deploy/oracle/worker.mjs /app/oracle/worker.mjs
COPY --from=build --chown=node:node /app/deploy/oracle/runtime.mjs /app/oracle/runtime.mjs
COPY --from=build --chown=node:node /app/deploy/oracle/server.mjs /app/oracle/server.mjs
RUN mkdir /data && chown node:node /data && chmod 700 /data
USER node
ENV DATA_DIR=/data ASSETS_DIR=/app/dist PORT=8080
EXPOSE 8080
CMD ["node","oracle/server.mjs"]
