# Standard Node.js 24 LTS slim image (includes built-in node:sqlite)
FROM node:24-slim

ENV NODE_ENV=production
WORKDIR /app

# Install production dependencies only (cached layer)
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# Copy application source
COPY server ./server
COPY public ./public
COPY ai-service ./ai-service

# Create writable data & uploads directories (override with mounted volume in production)
RUN mkdir -p /app/data /app/uploads && chown -R node:node /app

USER node
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["npm", "start"]
