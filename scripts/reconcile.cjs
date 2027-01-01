// Replays every journal found in the database named by DATABASE_URL and
// compares it with the stored folio state. Used after a backup is restored.
const { db } = require("../dist/store");
const { register, same } = require("../dist/catalogue");
const { replay } = require("./replay.cjs");
(async () => {
  await db.initialize();
  for (const r of await db.query("SELECT body FROM catalogue"))
    register(JSON.parse(r.body));
  const folios = await db.query(
    "SELECT id, state, version FROM folio ORDER BY id",
  );
  const rows = await db.query("SELECT * FROM decision ORDER BY folio, version");
  const journals = Map.groupBy(rows, (r) => r.folio);
  const bad = [];
  for (const f of folios) {
    const events = (journals.get(f.id) || []).map((e) => ({
      ...e,
      command: JSON.parse(e.command),
      snapshot: JSON.parse(e.snapshot),
    }));
    const { state, divergence } = replay(events);
    if (
      divergence ||
      !same(state, JSON.parse(f.state)) ||
      state.version !== f.version
    )
      bad.push({ folio: f.id, version: divergence?.version ?? state.version });
  }
  console.log(
    JSON.stringify({
      folios: folios.length,
      decisions: rows.length,
      divergent: bad,
    }),
  );
  await db.destroy();
  if (bad.length) process.exitCode = 1;
})();
