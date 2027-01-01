#!/usr/bin/env bash
# Backs up the running database, restores it into a separate disposable
# instance and replays every journal there.
set -euo pipefail
export MSYS_NO_PATHCONV=1
mkdir -p .tmp results
docker compose -p palimpsest exec -T db pg_dump -U evidence -d evidence > .tmp/backup.sql
trap 'docker stop -t 1 palimpsest-restore >/dev/null 2>&1 || true' EXIT
docker run -d --rm --name palimpsest-restore -e POSTGRES_USER=evidence -e POSTGRES_DB=evidence \
  -e POSTGRES_PASSWORD=restore-only -p 127.0.0.1:55433:5432 postgres:17-alpine >/dev/null
until docker exec palimpsest-restore pg_isready -h 127.0.0.1 -U evidence >/dev/null 2>&1; do sleep 1; done
docker exec -i palimpsest-restore psql -q -v ON_ERROR_STOP=1 -U evidence -d evidence < .tmp/backup.sql >/dev/null
DATABASE_URL=postgres://evidence:restore-only@127.0.0.1:55433/evidence node scripts/reconcile.cjs | tee results/restore.json
rm -f .tmp/backup.sql
