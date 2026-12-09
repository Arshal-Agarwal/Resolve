FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY migrations ./migrations
COPY openapi.yaml ./openapi.yaml
CMD ["node", "src/server.js"]
