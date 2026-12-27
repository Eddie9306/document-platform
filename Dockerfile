FROM node:26.15.1-bookworm-slim AS base
WORKDIR /app

FROM base AS build
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json tailwind.config.js eslint.config.mjs compose.yaml README.md AGENTS.md ./
COPY docs ./docs
COPY scripts ./scripts
COPY src ./src
COPY styles ./styles
COPY views ./views
COPY public ./public
COPY tests ./tests
RUN npm run lint && npm run build && npm test && npm prune --omit=dev --no-audit --no-fund

FROM base AS runtime
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/views ./views
COPY --from=build /app/public ./public
COPY samples ./samples
USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]
