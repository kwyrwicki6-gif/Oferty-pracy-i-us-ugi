FROM node:24-alpine
WORKDIR /app
COPY package.json package-lock.json ./
# Tylko zależności produkcyjne (sterownik pg); narzędzia testowe pomijamy.
RUN npm ci --omit=dev && npm cache clean --force
COPY server.js db.js ./
COPY public ./public
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 DATABASE_PATH=/data/app.db
RUN mkdir -p /data && chown node:node /data
VOLUME ["/data"]
EXPOSE 3000
USER node
CMD ["node", "server.js"]
