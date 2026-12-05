# ChequeLeaf in one container: the server, with the built web app next to it.
# Build:  docker build -t chequeleaf .
# The database and uploaded pictures live in /data, so mount a folder there to keep them.

FROM node:26-slim AS manifests
WORKDIR /app
# The manifests first, so a code change does not download every package again.
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY web/package.json web/

# Only what the server needs to run, without the build tools.
FROM manifests AS runtime-deps
RUN npm ci --omit=dev --workspace=server --no-audit --no-fund

FROM manifests AS build
RUN npm ci --no-audit --no-fund
COPY shared shared
COPY server server
COPY web web
RUN npm run build

FROM node:26-slim
ENV NODE_ENV=production \
    CHEQUELEAF_DATA=/data \
    CHEQUELEAF_HOST=127.0.0.1 \
    CHEQUELEAF_PORT=4300
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=runtime-deps /app/node_modules node_modules
COPY --from=build /app/shared/package.json shared/
COPY --from=build /app/shared/dist shared/dist
COPY --from=build /app/server/package.json server/
COPY --from=build /app/server/dist server/dist
COPY --from=build /app/web/dist/web/browser web/dist/web/browser
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
CMD ["node", "server/dist/main.js"]
