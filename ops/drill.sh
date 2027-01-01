#!/usr/bin/env bash
# Lost replica exercise: same seed and inputs as the healthy run, with one
# replica stopped during the workload, the alert observed and service restored.
set -euo pipefail
export BASE_URL="http://127.0.0.1:${EDGE_PORT:-8080}"
PROM="http://127.0.0.1:${PROMETHEUS_PORT:-9090}"
dc() { docker compose -p palimpsest "$@"; }
mkdir -p results
log() { echo "$(date -u +%FT%TZ) $*" | tee -a results/drill.log; }
: > results/drill.log
log "healthy run"
node --env-file=.env scripts/load.cjs healthy > /dev/null
log "interrupted run starts"
node --env-file=.env scripts/load.cjs interrupted > /dev/null & run=$!
sleep "${STOP_AFTER:-0.6}"
log "stopping west"; dc stop -t 1 west >/dev/null 2>&1; log "west stopped"
wait $run && log "workload finished within limits" || log "workload exceeded limits"
for _ in $(seq 20); do
  state=$(curl -fsS "$PROM/api/v1/alerts" | grep -o '"alertname":"ReplicaLost"[^]]*"state":"[a-z]*"' | grep -o 'state":"[a-z]*' | cut -d'"' -f3 || true)
  [ "$state" = firing ] && break; sleep 2
done
log "ReplicaLost is ${state:-absent}"
curl -fsS "$PROM/api/v1/alerts" > results/alert-firing.json
log "starting west"; dc start west >/dev/null 2>&1
until [ "$(docker inspect -f '{{.State.Health.Status}}' palimpsest-west-1)" = healthy ]; do sleep 1; done
log "west healthy"
sleep 6
log "traffic after recovery: $(for _ in $(seq 20); do curl -sI "$BASE_URL/health" | tr -d '\r' | awk 'tolower($1)=="x-node:"{print $2}'; done | sort | uniq -c | tr -s ' \n' ' ')"
for _ in $(seq 15); do
  curl -fsS "$PROM/api/v1/alerts" | grep -q ReplicaLost || break; sleep 2
done
curl -fsS "$PROM/api/v1/alerts" | grep -q ReplicaLost && log "alert still active" || log "ReplicaLost resolved"
