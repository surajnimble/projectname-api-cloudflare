# Container image for Cloudflare Containers (linux/amd64).
# Runs the Express API on port 8080. The Worker in cloudflare/worker.mjs starts it
# and forwards requests to it.
FROM node:22-bookworm-slim

# openssl: Prisma engine. python3/make/g++: fallback if bcrypt has no prebuilt binary.
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl ca-certificates python3 make g++ \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
ENV HUSKY=0

# Install dependencies. --ignore-scripts skips husky and the `postinstall` build
# (sources are not copied yet); bcrypt's native binary is rebuilt explicitly.
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts && npm rebuild bcrypt

# Prisma client + migrations
COPY prisma ./prisma
RUN npx prisma generate

# Compile TypeScript -> dist/
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npx tsc -p tsconfig.build.json

COPY cloudflare/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN sed -i 's/\r$//' /usr/local/bin/docker-entrypoint.sh && chmod +x /usr/local/bin/docker-entrypoint.sh

ENV PORT=8080
EXPOSE 8080

CMD ["docker-entrypoint.sh"]
