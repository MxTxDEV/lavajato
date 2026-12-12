#!/bin/sh
# Papéis do mesmo container:
#   web       -> aplica migrações, cria o primeiro Super Admin se configurado e sobe o app
#   worker    -> processador da fila de mensagens
#   migrate   -> só aplica as migrações
#   create-super-admin --email ... -> cria Super Admin (senha via stdin ou SUPER_ADMIN_PASSWORD)
set -e
cmd="${1:-web}"
shift || true
case "$cmd" in
  web)
    if [ -n "${SUPER_ADMIN_EMAIL:-}${SUPER_ADMIN_PASSWORD:-}" ]; then
      if [ -z "${SUPER_ADMIN_EMAIL:-}" ] || [ -z "${SUPER_ADMIN_PASSWORD:-}" ]; then
        echo "Configure SUPER_ADMIN_EMAIL e SUPER_ADMIN_PASSWORD juntos." >&2
        exit 1
      fi
    fi
    if [ "${MIGRATE_ON_START:-true}" = "true" ]; then node dist-scripts/migrate.mjs; fi
    if [ -n "${SUPER_ADMIN_EMAIL:-}" ]; then
      node dist-scripts/create-super-admin.mjs --email "$SUPER_ADMIN_EMAIL" --if-none
    fi
    exec node server.js
    ;;
  worker) exec node dist-scripts/worker.mjs "$@" ;;
  migrate) exec node dist-scripts/migrate.mjs ;;
  create-super-admin) exec node dist-scripts/create-super-admin.mjs "$@" ;;
  *) exec "$cmd" "$@" ;;
esac
