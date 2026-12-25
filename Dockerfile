ARG NODE_VERSION=26

FROM --platform=$BUILDPLATFORM node:${NODE_VERSION}-trixie-slim AS web
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY vite.config.ts ./
COPY shared ./shared
COPY web ./web
RUN npm run build

FROM --platform=$BUILDPLATFORM node:${NODE_VERSION}-trixie-slim AS packages
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev --no-audit --no-fund \
  && find node_modules -type f \( -name '*.d.ts' -o -name '*.d.mts' -o -name '*.d.cts' -o -name '*.map' -o -iname '*.md' \) -delete

FROM haproxytech/haproxy-debian:3.4.11 AS proxy

FROM node:${NODE_VERSION}-trixie-slim AS base
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates libatomic1 libjemalloc2 liblua5.4-0 libpcre2-8-0 wrk \
  && rm -rf /var/lib/apt/lists/*
COPY --from=proxy /opt/aws-lc/lib /opt/aws-lc/lib
COPY --from=proxy /usr/local/sbin/haproxy /usr/local/sbin/haproxy
RUN mkdir -p /data /opt/aws-lc/ssl \
  && chown node:node /data \
  && ln -s /etc/ssl/certs /opt/aws-lc/ssl/certs \
  && echo /opt/aws-lc/lib >/etc/ld.so.conf.d/aws-lc.conf \
  && ldconfig \
  && haproxy -vv
WORKDIR /app

FROM base AS pruefung
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY shared ./shared
COPY server ./server
COPY test ./test
USER node
CMD ["npm", "test"]

FROM base
ARG VERSION=dev
LABEL org.opencontainers.image.title="Fairway" \
  org.opencontainers.image.description="Schneller Reverse Proxy mit Oberfläche für Domains, Zertifikate und Zugriff" \
  org.opencontainers.image.source="https://github.com/MaximilianGT500/fairway" \
  org.opencontainers.image.url="https://lunoxia-studio.de/fairway/" \
  org.opencontainers.image.documentation="https://github.com/MaximilianGT500/fairway#readme" \
  org.opencontainers.image.version="${VERSION}" \
  org.opencontainers.image.licenses="MIT"
ENV NODE_ENV=production \
  HOST=0.0.0.0 \
  PORT=8098 \
  HTTP_PORT=80 \
  HTTPS_PORT=443 \
  DATA_DIR=/data
COPY --from=packages /app/node_modules ./node_modules
COPY --from=web /app/dist ./dist
COPY package.json ./
COPY shared ./shared
COPY server ./server
COPY docker/start.sh ./docker/start.sh
COPY --chmod=755 docker/fairway docker/entrypoint.sh /usr/local/bin/
USER node
EXPOSE 80 443 443/udp 8098
STOPSIGNAL SIGTERM
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --start-interval=2s --retries=3 \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT || 8098}/healthz`).then((reply) => process.exit(reply.ok ? 0 : 1), () => process.exit(1))"]
ENTRYPOINT ["entrypoint.sh"]
CMD ["sh", "docker/start.sh"]
