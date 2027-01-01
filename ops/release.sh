#!/usr/bin/env bash
# Promotes one immutable image. Migrations run as a separate step before the
# replicas. A failed health, rehearsal or release check restores the previous image.
set -euo pipefail
: "${IMAGE:?provide an immutable image reference}"
: "${RELEASE_DIR:?private path on release host}"
PROJECT="${PROJECT:-palimpsest}"
RELEASE="${RELEASE:-$IMAGE}"
mkdir -p "$RELEASE_DIR"
cp "$RELEASE_DIR/.env" .env
port=$(sed -n 's/^EDGE_PORT=//p' .env); base="http://127.0.0.1:${port:-8080}"
previous=$(cat "$RELEASE_DIR/active" 2>/dev/null || true)
dc() { docker compose -p "$PROJECT" "$@"; }
launch() { # image release
  export IMAGE="$1" RELEASE="$2"
  dc up -d --no-build --wait --wait-timeout "${WAIT:-150}" || return 1
  dc exec -T edge nginx -s reload || return 1
  curl -fsS --retry 5 --retry-connrefused "$base/health" | grep -qF "\"release\":\"$2\"" || return 1
  BASE_URL="$base" node --env-file=.env scripts/rehearsal.cjs || return 1
}
if [ "${PULL:-yes}" = yes ]; then docker pull "$IMAGE"; fi
if launch "$IMAGE" "$RELEASE"; then
  printf '%s %s\n' "$IMAGE" "$RELEASE" > "$RELEASE_DIR/active"
  echo "released $RELEASE"
else
  echo "release $RELEASE failed"
  if [ -n "$previous" ]; then
    launch ${previous% *} ${previous#* } && echo "restored ${previous#* }"
  fi
  exit 1
fi
