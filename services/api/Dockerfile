# ─── Stage 1: Builder ────────────────────────────────────────────────────────
FROM node:22-alpine AS builder

WORKDIR /app

# Copy workspace manifests first (better layer caching)
COPY package*.json ./
COPY turbo.json ./
COPY tsconfig.base.json ./

# Copy only the api service and its local package dependencies
COPY services/api/package*.json ./services/api/
COPY services/api/vendor/swagger-ui-dist ./services/api/vendor/swagger-ui-dist
COPY services/api/prisma ./services/api/prisma
COPY packages/shared-types/package*.json ./packages/shared-types/
COPY packages/gst-utils/package*.json ./packages/gst-utils/

# The selected workspaces do not install the root's dev-only Husky dependency.
RUN apk upgrade --no-cache \
    && npm pkg delete scripts.prepare \
    && npm ci --workspace=services/api --workspace=packages/shared-types --workspace=packages/gst-utils

# Copy source
COPY services/api/ ./services/api/
COPY packages/shared-types/ ./packages/shared-types/
COPY packages/gst-utils/ ./packages/gst-utils/

# Build
RUN npm run build --workspace=packages/shared-types
RUN npm run build --workspace=packages/gst-utils
RUN npm run build --workspace=services/api

# ─── Stage 2: Production ──────────────────────────────────────────────────────
FROM node:22-alpine AS production

# Security: run as non-root user
RUN apk upgrade --no-cache \
    && addgroup -g 1001 -S khatavani && adduser -S khatavani -u 1001

WORKDIR /app

# Copy production dependencies only
COPY package*.json ./
COPY services/api/package*.json ./services/api/
COPY services/api/vendor/swagger-ui-dist ./services/api/vendor/swagger-ui-dist
COPY services/api/prisma ./services/api/prisma
COPY packages/shared-types/package*.json ./packages/shared-types/
COPY packages/gst-utils/package*.json ./packages/gst-utils/

# The root prepare script invokes dev-only Husky, which is not installed here.
RUN npm pkg delete scripts.prepare \
    && npm ci --workspace=services/api --workspace=packages/shared-types --workspace=packages/gst-utils --omit=dev

RUN npm run db:generate --workspace=services/api \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
    && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack

# Copy built artifacts from builder
COPY --from=builder /app/services/api/dist ./services/api/dist
COPY --from=builder /app/packages/shared-types/dist ./packages/shared-types/dist
COPY --from=builder /app/packages/gst-utils/dist ./packages/gst-utils/dist

USER khatavani

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://localhost:3000/api/v1/health || exit 1

CMD ["node", "services/api/dist/main.js"]
