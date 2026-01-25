# PayFlow x402 - Docker Configuration
# Multi-stage build for optimized production image

# ============ BUILD STAGE ============
FROM node:20-alpine AS builder

WORKDIR /app

# Copy package files
COPY backend/package*.json ./backend/
COPY agent/package*.json ./agent/

# Install dependencies
RUN cd backend && npm ci --only=production
RUN cd agent && npm ci --only=production

# ============ PRODUCTION STAGE ============
FROM node:20-alpine AS production

WORKDIR /app

# Install dumb-init for proper signal handling
RUN apk add --no-cache dumb-init

# Create non-root user
RUN addgroup -g 1001 -S payflow && \
    adduser -S payflow -u 1001 -G payflow

    # Copy built node_modules
    COPY --from=builder /app/backend/node_modules ./backend/node_modules
    COPY --from=builder /app/agent/node_modules ./agent/node_modules

    # Copy application code
    COPY backend/ ./backend/
    COPY agent/ ./agent/
    COPY contracts/ ./contracts/

    # Set ownership
    RUN chown -R payflow:payflow /app

    # Switch to non-root user
    USER payflow

    # Expose port
    EXPOSE 3402

    # Health check
    HEALTHCHECK --interval=30s --timeout=10s --start-period=5s --retries=3 \
        CMD wget --no-verbose --tries=1 --spider http://localhost:3402/ || exit 1

        # Set environment
        ENV NODE_ENV=production
        ENV PORT=3402

        # Start with dumb-init
        WORKDIR /app/backend
        ENTRYPOINT ["dumb-init", "--"]
        CMD ["node", "serverV2.js"]
