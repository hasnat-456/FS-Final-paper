# Operations guide

## Clean launch

```
npm ci && npm run build && npm test
node scripts/setup.cjs
docker build -t palimpsest:local .
docker compose -p palimpsest up --no-build -d --wait
```

Order: database healthy, `migrate` completes, replicas healthy, edge starts. PostgreSQL and Redis publish no ports. Data lives in the `pg` volume.

## Cache

- Key `view:<folio>:<version>`. Version 0 of an unopened folio also names the collection and model.
- Value: the derived view of an immutable version. Expiry 300 seconds.
- Invalidation: none is needed. Each read first asks PostgreSQL for the live version number, so a commit changes the key. An entry can be unused but never wrong.
- Fallback: a Redis error, or a wait over 150 ms, becomes a direct read. Metric `palimpsest_cache_reads_total{result="bypass"}`.
- Measured medians: cold 4.8 ms, warm 3.7 ms, after a commit 4.9 ms. With Redis stopped: 5.1, 4.8 and 4.7 ms. No stale read in 60 commits. The gain is small because evaluating a small folio is cheap and repeated findings are also held in process.
- Measure with `node --env-file=.env scripts/cache-check.cjs redis-on`, then stop Redis and use `redis-off`.

## Locks

`SET LOCAL lock_timeout = 3s`, then the advisory transaction lock on the folio name, then the folio row. The order is always the same and each command takes one folio, so there is no lock cycle. The advisory lock covers folios with no row yet. Two names may share a hash, which only makes them wait for each other. After 3 seconds the client receives 503 and may resend the same key.

## Alerts (ops/alerts.yml)

| Alert | Threshold and window | First response | Recovery |
|---|---|---|---|
| ReplicaLost | fewer than 2 targets up for 15 s | `docker compose -p palimpsest ps`, read its log, `docker compose -p palimpsest start west` | both targets up |
| ReadersDegraded | p95 above 500 ms, or 5xx above 1%, for 30 s | failure events by request id, database health, then Redis | both false for a minute |

`bash ops/drill.sh` stops a replica during the workload, waits for the alert and restores it.

## Trace one decision

Take `X-Request-Id` from the browser network panel. The NGINX log has it with the upstream address. The replica log has it in the `decision` event with folio, version, actor and key. The journal row stores it in `request`, with the replica in `node`. Passwords and tokens are never logged.

## Backup and restore

`bash ops/restore.sh` dumps the database, restores it into a disposable instance and replays every journal there.

Needed to resume: `folio`, `decision`, `catalogue` and the secrets in .env. Regenerated at will: Redis entries, findings, rankings, plans, labels and metrics. `folio.state` itself can be rebuilt from `decision`.

## Release and rollback

`ops/release.sh` starts one image by digest, checks health, the release identifier and an authenticated rehearsal, and otherwise relaunches the image recorded in `$RELEASE_DIR/active`. Migration 2 only adds columns and tables with defaults, so the previous image can still read the database.

To roll back by hand: `IMAGE=<previous> RELEASE=<previous> docker compose -p palimpsest up -d --no-build --wait`.

## Query plan

`bash ops/query-plan.sh` builds 200,000 journal rows in a disposable database and prints the history lookup and insert cost with and without the unique `(folio, version)` and `(folio, key)` indexes.

Recorded in results/query-plan.txt: the lookup fell from a parallel sequential scan at 16.1 ms (12,582 buffers) to an index scan at 0.3 ms (14 buffers). Inserting 10,000 rows rose from 312 ms to 359 ms.

A recorded example is in results/browser-trace.json: one browser request, both log lines, its journal row and the decision counter around that moment.

## Cache effect on the database

500 live reads of one small folio (results/cache-database-load.json). With Redis each read cost 1.18 transactions and 3.22 block accesses. With Redis stopped it cost 2.03 and 6. So the cache roughly halves database work here, but never to zero, because every read still asks for the live version.

## One graph interval matched to a request

results/graph-interval.json and results/screens/grafana-interval.png cover 30 folio openings. The last request in that interval is followed to its log lines and its journal row. The interval was set through the dashboard address.

## Changed configuration from a clean folder

The v1.0.0 ZIP was unpacked in an empty folder, built, and started with `COLLECTION=ash` and `RELEASE=v1.0.0`. The appeal published at version 10 and replay agreed with all 10 decisions. results/clean-ash.package.json names the release and both data revisions.
