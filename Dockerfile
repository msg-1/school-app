FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY api/package.json api/
COPY web/package.json web/
COPY site/package.json site/
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-slim
WORKDIR /app
# Workers for passwords, files and packing answers. See common/passwords.ts.
ENV NODE_ENV=production UV_THREADPOOL_SIZE=8
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/api/package.json api/
COPY --from=build /app/api/dist api/dist
COPY --from=build /app/api/migrations api/migrations
COPY --from=build /app/web/dist web/dist
COPY --from=build /app/site/dist site/dist
USER node
EXPOSE 3000
CMD ["node", "api/dist/main.js"]
