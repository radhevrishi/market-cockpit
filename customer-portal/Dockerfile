FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY *.mjs schema.sql ./
COPY public/ public/
USER node
ENV NODE_ENV=production
CMD ["node", "server.mjs"]
