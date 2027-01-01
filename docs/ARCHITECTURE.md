# Architecture

```
browser (React) -> NGINX -> east | west (NestJS) -> PostgreSQL  (authority)
                                        |-------> Redis       (derived views)
Prometheus -> /metrics on each replica -> Grafana, alerts
```

| Layer | File | Responsibility |
|---|---|---|
| Transport | src/main.ts | guard, DTO validation, request id, error filter, metrics |
| Decisions | src/folio.ts | pure state machine: roles, phases, budget, label |
| Evidence | src/evidence.ts | reconstruction, ranking, findings, minimum explanations |
| Planning | src/planning.ts | exact recursive inspection policy |
| Seam model | src/seams.ts | one predictor for training, evaluation and the API |
| Catalogue | src/catalogue.ts | collection validation and content revisions |
| Persistence | src/store.ts, src/schema.ts | transaction, locks, journal, cache, migrations |
| Independent check | scripts/independent.cjs | shares no code with src |

## State in the browser

- Server state: `useFolio` polls the live folio every 4 seconds. A slower reply never replaces a newer version.
- Draft state: Redux holds the strips on the table, the strip in hand, and the chosen and pinned readings. It is cleared on sign-out.
- Derived state: every page reads the folio version in the address (`#/folio/<id>/<page>?at=<version>`). Findings are never stored in the browser.

## One command, browser to journal

1. The page sends key, version, action and payload.
2. NGINX adds `X-Request-Id` and picks a replica.
3. The guard checks the token (401) and the DTO refuses unknown or foreign fields (400).
4. `Ledger.apply` opens a transaction, takes the folio advisory lock, then checks the key. The same full command returns the original result. A different one is a 409.
5. It locks the folio row. `decide` checks role (403), version and phase (409).
6. State and journal row commit together. The response carries the new version.

## API

| Method and path | Purpose |
|---|---|
| POST /login | token for one role, 45 minutes |
| GET /api/collection?folio= | collection and model, as bound to a folio when given |
| GET /api/folio/:id?at= | live or historical view |
| POST /api/folio/:id | command |
| GET /api/folio/:id/events | journal |
| GET /api/folio/:id/plan?at= | all decisions, values and the next levels |
| GET /api/folio/:id/analysis?at=&omit=&blank=&only=&allowance= | read-only comparison |
| POST /api/folio/:id/check | surviving arrangement or nothing (inherited) |
| POST /api/folio/:id/examine | same, with every broken rule explained (added) |
| GET /api/folio/:id/explanation?at= | minimum readings or withdrawal, with search counts (added) |
| GET /api/folio/:id/package?at= | portable evidence package (added) |
| GET /api/seam?ink=&fibres=&gap= | operational join probability (added) |
| GET /health, GET /metrics | health with release id, metrics (blocked at NGINX) |

Errors are `{statusCode, message, request}`. 503 means the database or a folio lock is unavailable and nothing was accepted. That differs from an unopened folio, which is a 200 at version 0.

## Environment

| Variable | Meaning |
|---|---|
| DATABASE_URL | PostgreSQL. Without it, a local sql.js file is used |
| DB_FILE | local database file |
| REDIS_URL | optional cache |
| JWT_SECRET | shared signing key, 32+ characters, required with DATABASE_URL |
| CURATOR_PASSWORD, EXAMINER_PASSWORD, HISTORIAN_PASSWORD | desk passwords |
| COLLECTION | file name in data, default flood |
| RELEASE | identifier returned by /health and stored in packages |
| PORT, HOST | listener |
| EDGE_PORT, PROMETHEUS_PORT, GRAFANA_PORT | published loopback ports |
