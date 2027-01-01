# Release record

| Link | Value |
|---|---|
| Board item | none. No board was used |
| Application source | commit 48d8b6e. Later commits change records, documents and the Postman collection only |
| Local test run | 56 cases: 49 pass, 0 fail, 7 skipped without service addresses. The image build ran the same suite |
| Service and browser tests | 7 of 7 and 5 of 5, repeated on this source against temporary PostgreSQL and Redis containers |
| GitHub runs 1 to 7 | all failed. Run 7 (93dbb90) passed every step up to the stack build, then the container scan found a critical vulnerability with a fix available. publish, staging and deploy were skipped, so the gate worked |
| Response | 48d8b6e applies system updates and removes npm and yarn from the runtime image. The scan detail was not available, so this is the likely cause, not a confirmed one. Its run had not finished when this was written |
| Image | sha256:4d1b7766435e1d0475c9b8b8a727420fafe5c0917e1b1854fb650a1e64ef1681, local image id. Nothing has been published to a registry |
| Deployment | local Compose stack. /health reports release 48d8b6e |
| Rollback | results/rollback.txt (broken image refused) and results/rollback-records.txt (back to 2dabafc and forward again, 736 earlier journal rows unchanged) |
| Staging and approval | not performed. They need a self-hosted runner and an approver |
