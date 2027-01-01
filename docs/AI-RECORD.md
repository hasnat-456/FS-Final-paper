# AI assistance record

Tool: Claude, used through Claude Code on 1 January 2027 during the examination. The paper permits AI tools. AI assistance was substantial: Claude wrote nearly all of the changes after the `baseline` tag, the tests and the first draft of every document, including this one and the report.

| Area | What AI produced | How it was checked | Decision |
|---|---|---|---|
| Inherited defects | the list in docs/DECISIONS.md | found by reading the code against the paper. The corrected behaviour is covered by the checks listed there. The old code was not run against the new tests | corrected |
| Reconstruction | src/evidence.ts | compared with scripts/independent.cjs on both collections and 12 seeded folios | kept |
| Planning | src/planning.ts | compared with an unmemoised tree, 24 cases within 1e-9 | kept |
| Seam model | scripts/train.cjs, src/seams.ts | likelihood equations, held-out batches, API comparison | logistic regression |
| Transactions | src/store.ts, src/schema.ts | seven tests on real PostgreSQL and Redis with two replicas | advisory plus row lock |
| Interface | web/ | five browser journeys at 1366 and 390 pixels | kept |
| Operations | compose.yaml, ops/ | replica loss, Redis loss, database loss, rollback and restore were run on this computer | kept |

Limits of this checking: Claude ran the checks. The independent checker and the application were both written with the same AI tool. They share no code and use different methods, but a shared misreading of the paper is possible. A person should confirm the rules against the paper.
