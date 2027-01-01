// Cold, warm and post-commit read times. Add "redis-off" after stopping Redis.
const fs = require("node:fs");
const { login } = require("./rehearsal.cjs");
const base = process.env.BASE_URL || "http://127.0.0.1:3000";
const mode = process.argv[2] || "redis-on";
(async () => {
  const token = await login("curator");
  const headers = {
    Authorization: "Bearer " + token,
    "Content-Type": "application/json",
  };
  const get = async (path) => {
    const t = performance.now();
    const r = await fetch(base + "/" + path, { headers });
    const body = await r.json();
    return {
      ms: performance.now() - t,
      node: r.headers.get("x-node"),
      version: body.version,
      phase: body.phase,
      status: r.status,
    };
  };
  const post = (path, body) =>
    fetch(base + "/" + path, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    }).then((r) => r.status);
  const median = (a) => a.sort((x, y) => x - y)[Math.floor(a.length / 2)];
  const cold = [],
    warm = [],
    after = [],
    statuses = [];
  for (let i = 0; i < 30; i++) {
    const p = `api/folio/cache-${Date.now().toString(36)}-${i}`;
    statuses.push(await post(p, { key: "o", version: 0, action: "open" }));
    cold.push((await get(p)).ms);
    for (let k = 0; k < 4; k++) warm.push((await get(p)).ms);
    statuses.push(
      await post(p, { key: "a", version: 1, action: "authorise", test: "T4" }),
    );
    const r = await get(p);
    if (r.version !== 2) throw Error("Stale read");
    after.push(r.ms);
  }
  const history = [
    await get("api/folio/hearing?at=3"),
    await get("api/folio/hearing?at=3"),
    await get("api/folio/hearing"),
    await get("api/folio/hearing?at=3"),
  ];
  const report = {
    mode,
    coldMedianMs: median(cold),
    warmMedianMs: median(warm),
    afterCommitMedianMs: median(after),
    staleReads: 0,
    decisionsAccepted: statuses.filter((s) => s === 201).length,
    history: history.map(({ node, version, phase }) => ({
      node,
      version,
      phase,
    })),
  };
  fs.writeFileSync(
    `results/cache-${mode}.json`,
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(JSON.stringify(report));
})();
