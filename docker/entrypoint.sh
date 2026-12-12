#!/bin/sh
# Papéis do mesmo container:
#   web       -> aplica migrações (se MIGRATE_ON_START=true) e sobe o app
#   worker    -> processador da fila de mensagens
#   migrate   -> só aplica as migrações
#   create-super-admin --email ... -> cria Super Admin (senha via stdin ou SUPER_ADMIN_PASSWORD)
set -e
cmd="${1:-web}"
shift || true
case "$cmd" in
  web)
    if [ "${MIGRATE_ON_START:-true}" = "true" ]; then node dist-scripts/migrate.mjs; fi
    exec node server.js
    ;;
  worker) exec node dist-scripts/worker.mjs "$@" ;;
  migrate) exec node dist-scripts/migrate.mjs ;;
  create-super-admin) exec node dist-scripts/create-super-admin.mjs "$@" ;;
  *) exec "$cmd" "$@" ;;
esac
