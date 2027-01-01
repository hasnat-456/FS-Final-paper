# PALIMPSEST | CS-301L

The examination paper defines the rules of the Royal Archive. All manuscripts, historical claims, readings and training examples are fictional. Preserve a baseline in your private repository.

## Where to find things

| Need | File |
|---|---|
| What was built, results and limits | docs/REPORT.pdf |
| Architecture, API, environment variables | docs/ARCHITECTURE.md |
| Deployment, alerts, backup, rollback | docs/OPERATIONS.md |
| Engineering decisions | docs/DECISIONS.md |
| Requirement checklist and known gaps | docs/REQUIREMENTS.md |
| AI assistance | docs/AI-RECORD.md |
| Individual work record | docs/WORK-RECORD.md |
| Recorded results | results/ |

## Commands added to the baseline

    npm run policy                                        compare the planner with the independent tree
    node scripts/independent.cjs package results/hearing.package.json   verify a finding without the application
    node scripts/dossier.cjs exports/hearing.json         counts, policy and patches at every version
    npm run e2e                                           browser journeys, needs Chrome or Edge
    npm run submission                                    rebuild 241814.zip after editing docs/WORK-RECORD.md
    npm run migrate                                       PostgreSQL migrations, needs DATABASE_URL

`COLLECTION` may name any validated JSON file in data, so a new folio supplied by the panel can be copied to data/panel.json and started with `COLLECTION=panel` and a new `DB_FILE`.

## First launch

Use Node.js 22.12 or later in the 22 series, or Node.js 24, with npm. In the directory containing package.json run

    npm ci
    npm run build
    npm test
    npm start

Open http://127.0.0.1:3000/ in three independent browser profiles. Use the same folio identifier on each desk. Choose 1 to 40 lowercase letters, digits or hyphens.

| Account | Local password | Desk |
|---|---|---|
| curator | curator-local | Conservation |
| examiner | examiner-local | Transcription |
| historian | historian-local | Publication |

Use the single-process profile only on a private development machine. It stores the local archive in palimpsest.sqlite. The Postman collection in ops uses collection variables. Run Sign in after changing roles. Use a new folio identifier for each rehearsal.

## Hearing records

In another terminal in the same directory, run

    npm run smoke
    node scripts/field.cjs data/hearing.json hearing
    node scripts/replay.cjs exports/hearing.json 3
    node scripts/replay.cjs exports/hearing.json

The optional integer selects the version to reproduce. The field client uses all three accounts and writes the journal in exports. Change the last argument of the field command for a new hearing. Use npm run load for a local workload.

For the Ash Copy stop the first server. Set COLLECTION to ash and DB_FILE to ash.sqlite before starting the service. In Bash use

    COLLECTION=ash DB_FILE=ash.sqlite npm start

In PowerShell use

    $env:COLLECTION="ash"
    $env:DB_FILE="ash.sqlite"
    npm start

In the second terminal set COLLECTION to ash as well, using export COLLECTION=ash in Bash or $env:COLLECTION="ash" in PowerShell. Run

    node scripts/field.cjs data/appeal.json appeal
    node scripts/replay.cjs exports/appeal.json

Use separate databases per collection. Return to the Flood Depositions by clearing both settings in fresh terminals.

## Repository guide

- data/flood.json and data/ash.json define the two collections. The hearing and appeal files are command inputs.
- data/archive.json holds synthetic seams. Run node scripts/generate.cjs to regenerate the records. Run npm run train on a working copy to write data/model.json. Restart the service after a model change. Run npm run evaluate for evaluation.
- src contains the domain logic, service and persistence layer. web holds the React client. scripts provides local tools. Run npm run check and npm run build after editing.

## Network deployment in the lab

Use Docker with Compose v2. In a fresh working copy run these commands.

    node scripts/setup.cjs
    docker build -t palimpsest:local .
    docker compose up --no-build -d --wait
    docker compose ps

Setup generates an untracked .env file once. Use its role passwords for the network profile. The NGINX address is http://127.0.0.1:8080/. The two services use PostgreSQL and Redis. Open Grafana at http://127.0.0.1:3100/ using admin and GRAFANA_PASSWORD. Open the Palimpsest dashboard. Prometheus runs at http://127.0.0.1:9090/. A one-shot migrate service prepares PostgreSQL before the replicas start. ops/schema.sql is kept as the inherited baseline. If a port is taken, set EDGE_PORT, PROMETHEUS_PORT or GRAFANA_PORT in .env. Stop the stack with docker compose down to retain the database.

Set BASE_URL to http://127.0.0.1:8080 using export BASE_URL=http://127.0.0.1:8080 in bash or $env:BASE_URL="http://127.0.0.1:8080" in PowerShell. Run network clients as follows.

    node --env-file=.env scripts/rehearsal.cjs
    node --env-file=.env scripts/field.cjs
    node --env-file=.env scripts/load.cjs

## Release environment

Retain .github when importing the repository. GitHub Actions uses GHCR on main. Use a private repository with package publishing permission. Configure the archive environment with approvals and an isolated trusted Linux runner labelled palimpsest with Docker Compose, curl and registry pull access. RELEASE_DIR points to a private directory outside the checkout with a separately generated .env. Set ENABLE_RELEASE to yes only on the intended repository. The script uses the palimpsest Compose project and the local ports above.

Use an isolated lab environment. Exclude private credentials, access tokens, development databases and dependency folders from submissions.
