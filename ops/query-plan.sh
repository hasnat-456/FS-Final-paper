#!/usr/bin/env bash
# Measures the journal lookup on 200,000 synthetic rows in a disposable database.
set -euo pipefail
export MSYS_NO_PATHCONV=1
trap 'docker stop -t 1 palimpsest-plan >/dev/null 2>&1 || true' EXIT
docker run -d --rm --name palimpsest-plan -e POSTGRES_PASSWORD=plan postgres:17-alpine >/dev/null
until docker exec palimpsest-plan pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1; do sleep 1; done
docker exec -i palimpsest-plan psql -U postgres -v ON_ERROR_STOP=1 <<'SQL' | tee results/query-plan.txt
\set QUIET on
CREATE TABLE folio (id varchar PRIMARY KEY, state text NOT NULL);
CREATE TABLE decision (seq serial PRIMARY KEY, folio varchar NOT NULL REFERENCES folio(id), version integer NOT NULL,
  actor varchar NOT NULL, key varchar NOT NULL, command text NOT NULL, snapshot text NOT NULL, "at" varchar NOT NULL);
INSERT INTO folio SELECT 'f'||g, repeat('s',300) FROM generate_series(1,20000) g;
INSERT INTO decision(folio,version,actor,key,command,snapshot,"at")
  SELECT 'f'||f, v, 'curator', 'k'||f||'-'||v, repeat('c',120), repeat('s',300), '2027' FROM generate_series(1,10) v, generate_series(1,20000) f;
ANALYZE;
\echo == history lookup without the (folio, version) index ==
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM decision WHERE folio='f777' ORDER BY version;
\echo == cost of 10,000 inserts without the unique indexes ==
EXPLAIN (ANALYZE, COSTS OFF) INSERT INTO decision(folio,version,actor,key,command,snapshot,"at") SELECT 'f'||g, 11, 'curator', 'n'||g, 'c','s','2027' FROM generate_series(1,10000) g;
ALTER TABLE decision ADD UNIQUE (folio,version), ADD UNIQUE (folio,key);
ANALYZE decision;
\echo == history lookup with the index ==
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM decision WHERE folio='f777' ORDER BY version;
\echo == cost of 10,000 inserts with both unique indexes ==
EXPLAIN (ANALYZE, COSTS OFF) INSERT INTO decision(folio,version,actor,key,command,snapshot,"at") SELECT 'f'||g, 12, 'curator', 'm'||g, 'c','s','2027' FROM generate_series(1,10000) g;
SQL
