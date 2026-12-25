FROM node:24-alpine AS construction
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production VOLLEYSIS_DONNEES=/donnees
COPY --from=construction /app/package.json ./
COPY --from=construction /app/node_modules ./node_modules
COPY --from=construction /app/dist ./dist
COPY --from=construction /app/server ./server
COPY --from=construction /app/src/lib ./src/lib
RUN mkdir /donnees && chown node:node /donnees
USER node
VOLUME /donnees
EXPOSE 3000
CMD ["node", "server/index.ts"]
