FROM node:24-alpine

WORKDIR /app

COPY package.json ./
COPY server.js ./
COPY lib ./lib
COPY public ./public
COPY scripts ./scripts

RUN mkdir -p data backups && chown -R node:node /app

USER node

ENV NODE_ENV=production \
    PORT=3000 \
    DATABASE_FILE=/app/data/db.db \
    BACKUP_DIR=/app/backups

EXPOSE 3000
VOLUME ["/app/data", "/app/backups"]

HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1

CMD ["node", "server.js"]
