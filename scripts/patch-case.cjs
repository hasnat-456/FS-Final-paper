// Finds states where shared patches change the best decision: the optimal
// inspection differs from the one that would be best if every inspection used
// its own private patch. Also lists the immediate one-step reduction.
const { Engine } = require("../dist/evidence");
const { Planner } = require("../dist/planning");
const { synthetic } = require("./synthetic.cjs");
const model = require("../data/model.json");
const flood = require("../data/flood.json");
const first = (c, budget, readings) => {
  const p = new Planner(new Engine(c, model));
  return {
    p,
    s: p.start({ budget, readings }),
    list: p.choices(p.start({ budget, readings }), 0),
  };
};
const expectedLeft = (b) => b.reduce((n, x) => n + x.probability * x.size, 0);
function study(name, c, budget, readings = []) {
  const real = first(c, budget, readings);
  const free = first(
    { ...c, tests: c.tests.map((t) => ({ ...t, patches: [t.id] })) },
    budget,
    readings,
  );
  const removed = Object.fromEntries(
    real.list
      .slice()
      .filter((x) => x.id !== "STOP")
      .map((x) => [x.id, real.s.pool.length - expectedLeft(x.branches)]),
  );
  const best = real.list[0].id;
  const greedy = Object.keys(removed).sort(
    (a, b) => removed[b] - removed[a] || (a < b ? -1 : 1),
  )[0];
  const v = (l, id) => {
    const { worst, expected, cost } = l.find((x) => x.id === id);
    return { worst, expected, cost };
  };
  if (
    best === "STOP" ||
    free.list[0].id === best ||
    removed[greedy] <= removed[best] + 1e-9
  )
    return null;
  return {
    name,
    budget,
    readings,
    chosen: best,
    chosenValue: v(real.list, best),
    chosenRemovesNow: removed[best],
    greedy,
    greedyValue: v(real.list, greedy),
    greedyRemovesNow: removed[greedy],
    patches: Object.fromEntries(
      c.tests.map((t) => [t.id, t.patches.join("+")]),
    ),
    withoutSharing: free.list[0].id,
    withoutSharingValue: v(free.list, free.list[0].id),
  };
}
const found = [];
for (let b = 1; b <= 6; b++)
  found.push(study("flood", { ...flood, budget: b }, b));
for (let seed = 1; seed <= 300; seed++) {
  const c = synthetic(seed);
  found.push(study("synthetic seed " + seed, c, c.budget));
}
const cases = found.filter(Boolean);
require("node:fs").writeFileSync(
  "results/patch-case.json",
  JSON.stringify({ count: cases.length, example: cases[0] }, null, 2) + "\n",
);
console.log(
  JSON.stringify({ count: cases.length, example: cases[0] }, null, 2),
);
