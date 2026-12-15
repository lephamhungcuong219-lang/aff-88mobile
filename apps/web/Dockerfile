# syntax=docker/dockerfile:1
# Giao diện Next.js (bản standalone). Build từ thư mục gốc repo:
#   docker build -f apps/web/Dockerfile --build-arg API_URL=http://api:4000 -t acme-web .
# API_URL được ghi vào bản build (rewrite /api/* của Next): đổi địa chỉ API thì phải build lại.

ARG NODE_VERSION=24
ARG PNPM_VERSION=12.16.1

FROM node:${NODE_VERSION}-alpine AS build
ARG PNPM_VERSION
RUN npm install -g pnpm@${PNPM_VERSION}
WORKDIR /app

COPY packages/shared/package.json packages/shared/pnpm-lock.yaml packages/shared/pnpm-workspace.yaml packages/shared/tsconfig.json packages/shared/
RUN cd packages/shared && pnpm install --frozen-lockfile
COPY packages/shared/src packages/shared/src
RUN cd packages/shared && pnpm build

COPY apps/web/package.json apps/web/pnpm-lock.yaml apps/web/pnpm-workspace.yaml apps/web/
RUN cd apps/web && pnpm install --frozen-lockfile
COPY apps/web/next.config.ts apps/web/tsconfig.json apps/web/next-env.d.ts apps/web/
COPY apps/web/public apps/web/public
COPY apps/web/src apps/web/src

ARG API_URL=http://api:4000
ENV API_URL=${API_URL} \
    NEXT_STANDALONE=1 \
    NEXT_TELEMETRY_DISABLED=1
RUN cd apps/web && pnpm exec next build

FROM node:${NODE_VERSION}-alpine
RUN apk add --no-cache tini
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /app/apps/web/.next/static apps/web/.next/static
COPY --from=build --chown=node:node /app/apps/web/public apps/web/public
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=10s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "apps/web/server.js"]
