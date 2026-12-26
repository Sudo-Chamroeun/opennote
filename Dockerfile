FROM node:22-alpine AS builder
WORKDIR /app

COPY package*.json ./
RUN if [ -f package-lock.json ]; then npm ci; else npm install --no-audit --no-fund; fi

COPY . .
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app

LABEL org.opencontainers.image.title="opennote" \
      org.opencontainers.image.version="0.0.5" \
      org.opencontainers.image.source="https://github.com/Sudo-Chamroeun/opennote" \
      org.opencontainers.image.description="Self-hosted opennote central sync, auth, MCP, and web server"

ENV NODE_ENV=production
ENV PORT=10083
ENV DATA_DIR=/app/data

COPY package*.json ./
RUN if [ -f package-lock.json ]; then npm ci --omit=dev; else npm install --omit=dev --no-audit --no-fund; fi && npm install -g tsx

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/server.ts ./server.ts
COPY --from=builder /app/server ./server
COPY --from=builder /app/src/types.ts ./src/types.ts
COPY --from=builder /app/src/utils/diagram.ts ./src/utils/diagram.ts
COPY --from=builder /app/src/utils/icons.ts ./src/utils/icons.ts

RUN mkdir -p /app/data
VOLUME ["/app/data"]

EXPOSE 10083

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORT}/api/health || exit 1

CMD ["tsx", "server.ts"]
