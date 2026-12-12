# API image. Build from the repo root, because apps/api uses the code in packages/shared.
FROM node:22-slim AS build
WORKDIR /app/apps/api
COPY apps/api/package.json apps/api/package-lock.json ./
RUN npm ci
COPY packages/shared /app/packages/shared
COPY apps/api ./
RUN npm run build

FROM node:22-slim
ENV NODE_ENV=production
# `node dist/index.js` runs from here.
WORKDIR /app/apps/api
COPY apps/api/package.json apps/api/package-lock.json ./
RUN npm ci --omit=dev
COPY apps/api/migrations ./migrations
COPY --from=build /app/apps/api/dist ./dist
USER node
EXPOSE 8787
CMD ["node", "dist/index.js"]
