// Preserves what was known at every version of an exported journal: counts,
// strongest readings, policy, patches and the blank counterfactual.
//   node scripts/dossier.cjs exports/hearing.json
const fs = require("node:fs");
const path = require("node:path");
const { replay } = require("./replay.cjs");
const { engineFor, recommend } = require("../dist/evidence");
const file = process.argv[2];
const source = JSON.parse(fs.readFileSync(file, "utf8"));
const events = Array.isArray(source) ? source : source.journal;
const counts = ({ verdict, total, negative, positive, pairs, confidence }) => ({
  verdict,
  total,
  negative,
  positive,
  pairs,
  denialWeight: confidence,
});
const stages = Array.from({ length: events.length + 1 }, (_, v) => {
  const { state } = replay(source, v);
  const e = engineFor(state),
    f = e.analyse(state.readings);
  const plan = recommend(state, 0);
  return {
    version: v,
    command: v ? events[v - 1].command : null,
    phase: state.phase,
    budget: state.budget,
    readings: state.readings,
    patches: e.patches(state),
    finding: counts(f),
    transcriptions: f.transcriptions,
    strongest: f.strongest,
    policy: plan.suspended
      ? plan.suspended
      : plan.choices.map(({ id, worst, expected, cost }) => ({
          id,
          worst,
          expected,
          cost,
        })),
    explanation: e.explain(state.readings),
    ifBlank: state.readings
      .filter((r) => r.answer !== "blank")
      .map((r) => ({
        reading: r.test,
        ...counts(
          e.analyse(
            state.readings.map((x) =>
              x === r ? { ...x, answer: "blank" } : x,
            ),
          ),
        ),
      })),
  };
});
fs.mkdirSync("results", { recursive: true });
const out = "results/dossier-" + path.basename(file);
fs.writeFileSync(out, JSON.stringify(stages, null, 2) + "\n");
console.table(
  stages.map((s) => ({
    version: s.version,
    phase: s.phase,
    budget: s.budget,
    ...s.finding,
    next: Array.isArray(s.policy) ? s.policy[0].id : "suspended",
  })),
);
console.log("Written to " + out);
