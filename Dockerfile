FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
RUN mkdir -p /app/db
EXPOSE 3000
ENV PORT=3000
ENV DB_PATH=/app/db/submissions.db
CMD ["node", "server.js"]
