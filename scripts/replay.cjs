// Replays a journal export or evidence package from the opening data.
//   node scripts/replay.cjs exports/hearing.json [version]
// The folio's own collection and model revisions are used, so COLLECTION is
// not needed. Recalculated states are compared with the recorded snapshots.
const fs = require("node:fs");
const { opening, view, decide } = require("../dist/folio");
const { register, same } = require("../dist/catalogue");
function replay(source, at) {
  const pack = Array.isArray(source) ? { journal: source } : source;
  const events = pack.journal;
  if (pack.collection) register(pack.collection);
  if (pack.model) register(pack.model);
  const end = at ?? events.length;
  if (!Number.isInteger(end) || end < 0 || end > events.length)
    throw Error("Unknown decision");
  let state = opening(events[0]?.snapshot);
  let divergence = null;
  for (const e of events.slice(0, end)) {
    if (e.version !== state.version + 1) throw Error("Unexpected order");
    state = decide(state, e.command, e.actor);
    if (!divergence && !same(state, e.snapshot))
      divergence = {
        version: e.version,
        recalculated: state,
        recorded: e.snapshot,
      };
  }
  return { state, divergence };
}
module.exports = { replay };
if (require.main === module) {
  const source = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
  const { state, divergence } = replay(
    source,
    process.argv[3] === undefined ? undefined : Number(process.argv[3]),
  );
  console.log(JSON.stringify(view(state), null, 2));
  console.error(
    divergence
      ? "DIVERGENCE at version " + divergence.version
      : "Replay agrees with all " + state.version + " recorded decisions",
  );
  if (divergence) process.exitCode = 1;
}
