FROM node:26.15.1-bookworm-slim@sha256:91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214 AS base
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /app

FROM base AS build
COPY package.json package-lock.json ./
RUN --mount=type=cache,id=folio-npm-packages,target=/root/.npm,sharing=locked \
    PRISMA_SKIP_POSTINSTALL_GENERATE=true npm ci --prefer-offline --no-audit --no-fund
COPY prisma ./prisma
RUN ./node_modules/.bin/prisma generate
COPY tsconfig.json tailwind.config.js eslint.config.mjs compose.yaml README.md AGENTS.md ./
COPY docs ./docs
COPY scripts ./scripts
COPY src ./src
COPY styles ./styles
COPY views ./views
COPY public ./public
COPY tests ./tests
RUN npm run lint && npm run build && npm test
RUN --mount=type=cache,id=folio-npm-packages,target=/root/.npm,sharing=locked \
    npm prune --omit=dev --prefer-offline --no-audit --no-fund

FROM base AS runtime
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
RUN apt-get update && apt-get install -y --no-install-recommends poppler-utils libgsf-bin && rm -rf /var/lib/apt/lists/*
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/views ./views
COPY --from=build /app/public ./public
COPY --from=build /app/prisma ./prisma
COPY samples ./samples
USER node
EXPOSE 3000
CMD ["sh", "-c", "./node_modules/.bin/prisma migrate deploy && exec node dist/main.js"]
