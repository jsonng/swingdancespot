# syntax=docker/dockerfile:1
# SwingDanceSpot — multi-stage production image (Railway-ready).
# node:sqlite needs Node >= 22.13 (matches package.json engines), so Node 22 slim is used.

FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-slim AS runtime
ENV NODE_ENV=production \
    PORT=3000 \
    DATA_DIR=/app/data
WORKDIR /app
COPY --from=build /app/package.json /app/package-lock.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
# Hybrid scraper is plain JS loaded at runtime by the admin scraper.
COPY --from=build /app/server/scraper ./server/scraper
RUN mkdir -p /app/data && chown -R node:node /app/data
USER node
EXPOSE 3000
# Mount a persistent volume at /app/data so SQLite survives redeploys.
VOLUME ["/app/data"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--disable-warning=ExperimentalWarning", "dist/server/index.js"]
