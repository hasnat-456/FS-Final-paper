# Incident report: one API replica lost

Exercise on the isolated Compose stack, 1 January 2027. Times are UTC. Sources: results/drill.log, results/load-interrupted.json, results/load-interrupted-raw.csv, results/alert-firing.json.

| Time | Event |
|---|---|
| 06:05:55 | The workload starts: seed 20270101, 1,000 operations, 20 clients |
| 06:05:56 | `west` is stopped on purpose |
| 06:05:58 | The workload finishes on `east` |
| 06:06:25 | ReplicaLost is firing |
| 06:06:26 | `west` is started |
| 06:06:34 | `west` is healthy. Redundancy was lost for about 37 seconds |
| 06:06:41 | 20 requests split 10 and 10 |
| 06:06:42 | ReplicaLost is resolved |

**Symptom.** Two requests received a 502. Six command attempts had no usable reply and were sent again.

**Measurement.** 2 of 1,000 operations failed unexpectedly (0.2%). Live-read p95 was 60.6 ms, against 54.8 ms in the healthy run. `east` answered 765 requests and `west` 233.

**Cause.** Both 502 replies were to deliberately stale POST commands in flight when `west` stopped. NGINX retries reads on the other replica, but it does not repeat a POST it has already sent.

**Corrective decision.** Keep that NGINX rule. A proxy cannot know whether a command was committed. The client sends the command again with the same key, and the journal returns the original result if it was accepted. The immediate repair was to restart the replica.

**Recovery check.** All 120 acknowledged keys are in the journal once, with none missing and none unexplained. Both replicas answered again and the alert cleared.

**Would change the decision.** Evidence of a user seeing a 502 for a command the interface does not resend.
