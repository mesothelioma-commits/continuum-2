# Continuum 2.0 server image (P03.2). Two stages: build the web app, then a runtime with production dependencies
# only, running as the unprivileged node user with data in /data. Node runs the TypeScript directly.
FROM node:24.24.0-alpine AS build
WORKDIR /app
COPY package.json package-lock.json .npmrc tsconfig.base.json ./
COPY packages ./packages
COPY apps ./apps
RUN npm ci --ignore-scripts && npm run -w @cn2/web build

FROM node:24.24.0-alpine
ENV NODE_ENV=production CN2_DATA_DIR=/data CN2_LISTEN_HOST=0.0.0.0 CN2_PORT=5280
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY packages ./packages
COPY apps/server ./apps/server
COPY apps/worker ./apps/worker
COPY apps/web/package.json ./apps/web/package.json
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force && rm -rf packages/*/test apps/*/test \
 && mkdir -p /data && chown node:node /data
COPY --from=build /app/apps/web/dist ./apps/web/dist
ARG CN2_BUILD=dev
ENV CN2_BUILD=$CN2_BUILD
USER node
VOLUME /data
EXPOSE 5280
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=3 CMD wget -qO- http://127.0.0.1:5280/health/ready >/dev/null || exit 1
CMD ["node", "apps/server/src/main.ts"]
