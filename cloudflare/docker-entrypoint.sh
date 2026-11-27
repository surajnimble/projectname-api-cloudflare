#!/bin/sh
set -e

# Apply pending Prisma migrations on every start (safe to repeat).
# Set RUN_MIGRATIONS=false to skip, e.g. when DATABASE_URL is a pooled connection.
if [ "${RUN_MIGRATIONS:-true}" = "true" ]; then
  echo "[entrypoint] running prisma migrate deploy"
  npx prisma migrate deploy
fi

exec node dist/server.js
