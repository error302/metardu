# METARDU Production Dockerfile
# Multi-stage build: deps â†’ build â†’ minimal runtime
FROM node:20-alpine AS deps
WORKDIR /app
# Install node-gyp and canvas dependencies for Alpine
RUN apk add --no-cache python3 make g++ cairo-dev pango-dev libjpeg-turbo-dev giflib-dev
COPY package.json package-lock.json* ./
COPY scripts/ ./scripts/
# Use the Node headers already shipped in node:20-alpine instead of letting
# node-gyp download them from unofficial-builds.nodejs.org. Some build
# networks (e.g. the Oracle Cloud VM) time out fetching those headers even
# though the host can reach them, so we point node-gyp at /usr/local.
ENV npm_config_nodedir=/usr/local
# Network fetches inside Docker occasionally abort mid-install (npm exit 146);
# retry with a short pause and prefer anything already in the local npm cache.
RUN for attempt in 1 2 3; do \
      if npm ci --legacy-peer-deps --prefer-offline --no-audit --no-fund; then exit 0; fi; \
      echo "npm ci attempt $attempt failed; retrying"; \
      if [ "$attempt" -eq 3 ]; then exit 1; fi; \
      sleep 5; \
    done

FROM node:20-alpine AS builder
WORKDIR /app
# Runtime canvas libs needed for static page generation
RUN apk add --no-cache cairo pango libjpeg-turbo giflib
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
ENV DISABLE_PWA=true
ENV NODE_OPTIONS="--max-old-space-size=4096"
# Build requires some env vars to be present (even if placeholder)
ARG DATABASE_URL="postgresql://build:build@localhost/build"
ARG AUTH_SECRET="build-placeholder-not-used-at-runtime"
ARG NEXT_PUBLIC_APP_URL="https://metardu.space"
ARG NEXT_PUBLIC_PAYPAL_CLIENT_ID=""
ENV DATABASE_URL=$DATABASE_URL
ENV AUTH_SECRET=$AUTH_SECRET
ENV NEXT_PUBLIC_APP_URL=$NEXT_PUBLIC_APP_URL
# Collaboration socket endpoint. NEXT_PUBLIC_* values are inlined into the
# client bundle at build time, so they are build inputs â€” setting them only on
# the running container does nothing. SAME_ORIGIN=1 makes the browser use
# wss://<page host>/ws/collaboration, which next.config.js rewrites to
# http://metardu-collaboration:3001 and the Cloudflare tunnel already carries.
# The explicit URL is the fallback for builds that disable same-origin.
ARG NEXT_PUBLIC_COLLABORATION_SAME_ORIGIN=1
ENV NEXT_PUBLIC_COLLABORATION_SAME_ORIGIN=$NEXT_PUBLIC_COLLABORATION_SAME_ORIGIN
ARG NEXT_PUBLIC_WS_URL="wss://metardu.space/ws/collaboration"
ENV NEXT_PUBLIC_WS_URL=$NEXT_PUBLIC_WS_URL
ENV NEXT_PUBLIC_PAYPAL_CLIENT_ID=$NEXT_PUBLIC_PAYPAL_CLIENT_ID
# AUDIT FIX (C10, 2026-07-02): Removed IGNORE_TYPE_ERRORS=true â€” TypeScript
# errors now block production builds. tsc --noEmit passes clean as of
# this commit. If type errors are reintroduced, fix them; do not re-enable.
# AUDIT FIX (2026-07-05): Removed `npx prisma generate` â€” the Prisma client
# was dead code (src/lib/db/client.ts had 0 importers and has been deleted).
# All DB access goes through src/lib/db.ts (raw pg Pool). This saves ~10s
# of build time and ~50MB of image size.
# T1.1 FIX (2026-07-09): Deleted prisma/schema.prisma entirely â€” it was
# deprecated dead code with zero importers, zero deps, and a deprecation
# banner prescribing its own deletion. Raw SQL in src/lib/db/migrations/
# is the single source of truth for the schema.
RUN npm run build

FROM node:20-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
# MEMORY: Node sizes its default old-space heap from total HOST memory, not
# the container's cgroup limit — so in a memory-capped container V8 stays
# lazy until the OOM killer arrives. Cap the heap explicitly; compose can
# override via METARDU_NODE_MAX_OLD_SPACE (in MB). Default suits a 512-768MB
# container budget (heap + native overhead + page cache).
ENV NODE_OPTIONS="--max-old-space-size=400"

# Install runtime canvas dependencies (for PDF/image generation)
RUN apk add --no-cache cairo pango libjpeg-turbo giflib

# NOTE: Python runtime removed â€” the Python worker runs in its own container.
# If worker scripts are needed, call them via HTTP (PYTHON_COMPUTE_URL).

# Non-root user for security
RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 nextjs

# Copy standalone build output
COPY --from=builder /app/public ./public
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static

# Copy migration files and unified runner for startup migration
COPY --from=builder /app/src/lib/db/migrations ./migrations
COPY --from=builder /app/scripts/migrate-unified.mjs ./migrate-unified.mjs
# Post-deploy schema verification gate (deploy.yml runs this in-container)
COPY --from=builder /app/scripts/verify-migrations.mjs ./verify-migrations.mjs
COPY docker-entrypoint.sh ./docker-entrypoint.sh

# Worker output directory
RUN mkdir -p /app/download/worker-output && chown -R nextjs:nodejs /app/download



# Strip Windows CRLF line endings and ensure entrypoint is executable
RUN sed -i 's/\r//' ./docker-entrypoint.sh && \
    chmod +x ./docker-entrypoint.sh

# Health check
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/public/health || exit 1

USER nextjs

EXPOSE 3000

ENTRYPOINT ["sh", "docker-entrypoint.sh"]

