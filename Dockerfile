FROM node:24-bookworm-slim

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY server.mjs index.html ./
COPY css/ ./css/
COPY js/ ./js/

ENV NODE_ENV=production HOST=0.0.0.0 PORT=8931
EXPOSE 8931
USER node

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + process.env.PORT + '/', { signal: AbortSignal.timeout(3000) }).then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]

CMD ["node", "server.mjs"]
