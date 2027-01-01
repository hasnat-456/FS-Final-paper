# Engineering decisions

## 1. Cache immutable versions, not the live folio
- Constraint: the latest view must reflect the acknowledged version on either replica.
- Options: delete a `folio:<id>` key after commit (inherited), or key by version.
- Chosen: key by version, after one indexed read of the version number.
- Reason: a slow reader could put an old view back after the delete. The inherited code also cached `?at=` views under the live key.
- Reconsider if: the version lookup dominates database load.

## 2. Advisory lock plus row lock
- Constraint: an unopened folio has no row to lock.
- Options: serializable isolation with retries, insert-first, or an advisory lock.
- Chosen: a transaction advisory lock on the folio name with a 3 second limit.
- Evidence: ten simultaneous first commands on two replicas gave one success and nine conflicts.
- Reconsider if: hash collisions or hot folios show up as lock waits.

## 3. A disputed box is a property of the arrangement (archival assumption)
- Constraint: one box may have been misfiled, but the paper does not say which.
- Options: fix one suspect box for the whole collection, or judge it per arrangement.
- Chosen: per arrangement, as the paper's counting rule requires. An arrangement counts once.
- Consequence: two surviving arrangements may blame different boxes. The interface names the box for each.
- Reconsider if: catalogue research identifies the misfiled box.

## 4. Every child state follows the same lexicographic rule
- Constraint: worst pairs first, then expected pairs, then expected cost.
- Options: optimise the root triple over all whole trees, or solve each child by the same rule.
- Chosen: the recursive rule, because the paper says so. A whole-tree search could accept a worse child worst case where it does not affect the root.
- Evidence: 24 of 24 cases agree with an independent unmemoised tree within 1e-9.

## 5. Bind a folio to its collection and model
- Constraint: later readers must reproduce what was known, even after retraining.
- Options: use whatever files the server has, or store content revisions.
- Chosen: a SHA-256 content revision in the state and journal, with both bodies in an append-only table.
- Evidence: a test restarts the service on another collection and the folio keeps its own.

## 6. Logistic regression over a tree
- Evidence: development Brier 0.1850 for logistic, 0.1959 for the best tree, 0.2451 for the constant. The choice was fixed before the final batches were read.
- Reconsider if: new archives show calibration bands drifting.

## Defects corrected in the inherited code

| Defect | Effect | Check |
|---|---|---|
| Seam gap divided by 25 in training but 20 in the API | served probabilities differed from evaluated ones | API and evaluation agree on 60 seams |
| `?` could join an exterior marker, and margins joined each other | illegal seams accepted | edge rule test |
| `before` ignored the shared row | wrong claims | before test |
| A blank did not consume patches | a spent patch could be used again | blank test |
| Policy memo used the set size as its key | different sets shared a value | independent policy test |
| Policy averaged branches equally, ignored 0.20 and cost, had no STOP and stopped at depth 3 | wrong recommendation | independent policy test |
| A repeated key returned the current state, and compared only the action | wrong replay, silent mismatch | idempotency tests |
| A blank could be revised, and a correction could repeat the answer | evidence from nothing | correction test |
| Training fitted on 1 to 90 with no development step | no honest model choice | training record |
| Prometheus used `folio_name`, not `job_name` | invalid configuration | stack started |

## 7. Why a decision tree is the third model
- Constraint: a third method should be able to show whether the logistic form misses something.
- Options: another linear model, nearest neighbours, or a small tree.
- Chosen: a tree. It can represent thresholds and interactions between ink, fibres and gap, which the logistic model cannot without extra features. It still gives a value for any valid reading.
- Result: it scored worse on the development batches (0.1959 against 0.1850), so the extra flexibility was not useful here.

## 8. Extra fields in a collection file are ignored
- Constraint: the examiner may supply revised files, and the paper does not forbid notes in them.
- Options: refuse unknown fields, or ignore them.
- Chosen: ignore them. They take part in the content revision, so a changed file still has a new identity. API commands do refuse unknown fields.

## Definition of done

| Stage | Done when |
|---|---|
| Implementation | the rule in the paper is met, types and formatting pass, and no working feature was removed |
| Verification | a test fails without the change or an independent calculation agrees, and the full suite passes |
| Review | a person other than the author has read the change and its evidence. This has not happened for this release |
| Deployment | the image is healthy, reports the expected release, passes the authenticated rehearsal and can be rolled back |

## Named inputs for corrected defects

On 1 January 2027 the `baseline` evidence code was run on these small inputs and compared with the current code. Only these five were run on the old code. The other defects were found by reading it.

| Case | Input | Expected | Baseline gave | Now | Repeat with |
|---|---|---|---|---|---|
| edge-unknown-margin | `join("?", "^")` | false | true | false | test "edge rule" |
| edge-margins | `join("$", "$")` | false | true | false | test "edge rule" |
| seam-gap | ink 80, fibres 60, gap 10, each code with its own fitted weights | gap / 25, as in training | 0.7453, using gap / 20 | 0.7935, using gap / 25 | `npm run evaluate` |
| blank-patches | T4 read blank, then tests that share its patches | none offered | T2 offered | none | test "a blank still consumes credits and patches" |
| before-row | Q in Dawn, B in Dusk, claim "Q before B" | false | true | false | test "a before claim needs one shared row" |
| one-subject | Flood without W, or with both subjects able to share a row | refused | not run | refused | test "each row must keep one subject" |
