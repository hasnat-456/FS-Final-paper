// Measured workload: 100 warm-up reads, then 1,000 seeded operations from 20
// concurrent clients, with at least 100 decisions on independent folios.
//   node --env-file=.env scripts/load.cjs healthy
//   node --env-file=.env scripts/load.cjs interrupted   (stop a replica midway)
const fs = require("node:fs");
const os = require("node:os");
const { login } = require("./rehearsal.cjs");
const base = process.env.BASE_URL || "http://127.0.0.1:3000";
const label = process.argv[2] || "local";
const SEED = 20270101,
  OPERATIONS = 1000,
  CLIENTS = 20,
  FOLIOS = 60;
let seed = SEED;
const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const rank = (sorted, q) => sorted[Math.ceil(q * sorted.length) - 1] ?? null;
// The operation list depends only on the seed, so both runs use equal inputs.
const plan = [];
for (let i = 0; i < FOLIOS; i++)
  plan.push(
    { kind: "decision", folio: i, step: 0 },
    { kind: "decision", folio: i, step: 1 },
  );
while (plan.length < OPERATIONS) {
  const u = rand();
  plan.push({
    kind:
      u < 0.02
        ? "conflict"
        : u < 0.8
          ? "live"
          : u < 0.9
            ? "history"
            : "journal",
    folio: Math.floor(rand() * FOLIOS),
  });
}
for (let i = plan.length - 1; i > 0; i--) {
  const j = Math.floor(rand() * (i + 1));
  [plan[i], plan[j]] = [plan[j], plan[i]];
}
const due = new Map(); // keep each folio's two decisions in order
for (const op of plan)
  if (op.kind === "decision") {
    op.step = due.get(op.folio) || 0;
    due.set(op.folio, op.step + 1);
  }
async function run() {
  const token = await login("curator");
  const prefix = "load-" + Date.now().toString(36) + "-";
  const nodes = {},
    statuses = {},
    log = [],
    sent = new Map(),
    ready = new Map();
  async function call(path, body) {
    const began = performance.now(),
      at = Date.now();
    try {
      const r = await fetch(base + "/" + path, {
        method: body ? "POST" : "GET",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + token,
        },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(5000),
      });
      await r.arrayBuffer();
      const node = r.headers.get("x-node") || "edge";
      return {
        at,
        status: r.status,
        node,
        ms: performance.now() - began,
        request: r.headers.get("x-request-id"),
      };
    } catch (e) {
      return {
        at,
        status: e.name === "TimeoutError" ? "timeout" : "network",
        node: "none",
        ms: performance.now() - began,
      };
    }
  }
  const warm = prefix + "warm";
  for (let i = 0; i < 100; i++) await call("api/folio/" + warm);
  const began = performance.now(),
    started = new Date().toISOString();
  let next = 0;
  await Promise.all(
    Array.from({ length: CLIENTS }, async () => {
      while (next < plan.length) {
        const op = plan[next++],
          id = prefix + op.folio,
          path = "api/folio/" + id;
        let out;
        if (op.kind === "live") out = await call(path);
        else if (op.kind === "history") out = await call(path + "?at=0");
        else if (op.kind === "journal") out = await call(path + "/events");
        else if (op.kind === "conflict")
          out = await call(path, {
            key: "stale-" + Math.random().toString(36).slice(2),
            version: 99,
            action: "submit",
          });
        else {
          const before = ready.get(id) || Promise.resolve();
          let done;
          ready.set(id, new Promise((r) => (done = r)));
          await before;
          const body = op.step
            ? {
                key: id + "-1",
                version: 1,
                action: "authorise",
                test: process.env.LOAD_TEST || "T4",
              }
            : { key: id + "-0", version: 0, action: "open" };
          out = await call(path, body);
          // An unacknowledged command is retried with the same key.
          for (let n = 0; n < 5 && !(out.status < 500); n++) {
            log.push({ kind: "unacknowledged", ...out });
            await new Promise((r) => setTimeout(r, 200));
            out = await call(path, body);
          }
          if (out.status === 201) sent.set(body.key, id);
          done();
        }
        log.push({ kind: op.kind, folio: id, ...out });
        nodes[out.node] = (nodes[out.node] || 0) + 1;
        statuses[out.status] = (statuses[out.status] || 0) + 1;
      }
    }),
  );
  const seconds = (performance.now() - began) / 1000;
  const journal = new Set();
  for (let i = 0; i < FOLIOS; i++) {
    const r = await fetch(base + "/api/folio/" + prefix + i + "/events", {
      headers: { Authorization: "Bearer " + token },
    });
    for (const e of await r.json()) journal.add(e.key);
  }
  const ok = (x) => x.status === 200 || x.status === 201;
  const stats = (kinds) => {
    const t = log
      .filter((x) => kinds.includes(x.kind) && ok(x))
      .map((x) => x.ms)
      .sort((a, b) => a - b);
    return {
      n: t.length,
      p50ms: rank(t, 0.5),
      p95ms: rank(t, 0.95),
      maxms: t.at(-1) ?? null,
    };
  };
  const finals = log.filter((x) => x.kind !== "unacknowledged");
  const conflicts = finals.filter(
    (x) => x.kind === "conflict" && x.status === 409,
  ).length;
  const unexpected = finals.filter(
    (x) => !ok(x) && !(x.kind === "conflict" && x.status === 409),
  ).length;
  const report = {
    label,
    started,
    seed: SEED,
    base,
    hardware: {
      cpu: os.cpus()[0].model,
      logicalCpus: os.cpus().length,
      memoryGiB: +(os.totalmem() / 2 ** 30).toFixed(1),
      os: os.version(),
    },
    data: { independentFolios: FOLIOS, journalRowsAdded: journal.size },
    workload: {
      warmup: 100,
      operations: OPERATIONS,
      clients: CLIENTS,
      mix: Object.fromEntries(
        Object.entries(Object.groupBy(plan, (p) => p.kind)).map(([k, v]) => [
          k,
          v.length,
        ]),
      ),
    },
    seconds,
    throughputPerSecond: OPERATIONS / seconds,
    all: stats(["live", "history", "journal", "decision"]),
    liveReads: stats(["live"]),
    decisions: stats(["decision"]),
    statuses,
    deliberateConflicts: conflicts,
    unexpectedFailures: unexpected,
    unexpectedRate: unexpected / OPERATIONS,
    unacknowledgedAttempts: log.filter((x) => x.kind === "unacknowledged")
      .length,
    replicas: nodes,
    reconciliation: {
      acknowledgedKeys: sent.size,
      journalKeys: journal.size,
      acknowledgedButMissing: [...sent.keys()].filter((k) => !journal.has(k)),
      journaledButUnacknowledged: [...journal].filter((k) => !sent.has(k)),
    },
  };
  fs.mkdirSync("results", { recursive: true });
  fs.writeFileSync(
    `results/load-${label}.json`,
    JSON.stringify(report, null, 2) + "\n",
  );
  fs.writeFileSync(
    `results/load-${label}-raw.csv`,
    "at,kind,folio,status,node,ms,request\n" +
      log
        .map((x) =>
          [
            x.at,
            x.kind,
            x.folio,
            x.status,
            x.node,
            x.ms.toFixed(2),
            x.request,
          ].join(),
        )
        .join("\n") +
      "\n",
  );
  console.log(JSON.stringify(report, null, 2));
  if (
    unexpected / OPERATIONS >= 0.01 ||
    report.reconciliation.acknowledgedButMissing.length
  )
    process.exitCode = 1;
}
run();
