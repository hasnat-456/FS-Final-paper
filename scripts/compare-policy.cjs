// Compares every first decision of the application with the independent tree,
// for both collections, each rehearsal stage and seeded synthetic folios.
const fs = require("node:fs");
const { Engine } = require("../dist/evidence");
const { Planner } = require("../dist/planning");
const { policy } = require("./independent.cjs");
const { synthetic } = require("./synthetic.cjs");
const model = require("../data/model.json");
const read = (n) => JSON.parse(fs.readFileSync("data/" + n + ".json"));
const r = (test, answer) => ({ test, answer, revision: 1 });
const cases = [
  ["flood opening", read("flood"), []],
  ["flood after T4 yes", read("flood"), [r("T4", "yes")]],
  ["flood after T4 blank", read("flood"), [r("T4", "blank")]],
  ["ash opening", read("ash"), []],
  ...Array.from({ length: 20 }, (_, i) => [
    "synthetic seed " + (i + 1),
    synthetic(i + 1),
    [],
  ]),
];
const rows = cases.map(([name, c, readings]) => {
  const engine = new Engine(c, model),
    planner = new Planner(engine);
  const budget = readings.reduce(
    (n, x) => n - c.tests.find((t) => t.id === x.test).cost,
    c.budget,
  );
  const began = performance.now();
  const start = planner.start({ budget, readings });
  const mine = planner.choices(start, 0);
  const milliseconds = performance.now() - began;
  const other = policy(c, readings);
  const gap = Math.max(
    ...other.options.map((o) => {
      const m = mine.find((x) => x.id === o.id);
      return m
        ? Math.max(
            Math.abs(m.worst - o.worst),
            Math.abs(m.expected - o.expected),
            Math.abs(m.cost - o.cost),
          )
        : Infinity;
    }),
  );
  return {
    name,
    arrangements: start.pool.length,
    first: mine[0].id,
    independentFirst: other.first,
    decisionsCompared: other.options.length,
    largestDifference: gap,
    agree:
      mine[0].id === other.first &&
      mine.length === other.options.length &&
      gap <= 1e-9,
    distinctStates: planner.states,
    treeNodes: other.nodes,
    milliseconds: +milliseconds.toFixed(2),
    independentMilliseconds: +other.milliseconds.toFixed(2),
    cheapest: planner.cheapest(start),
    optimal: {
      worst: mine[0].worst,
      expected: mine[0].expected,
      cost: mine[0].cost,
    },
  };
});
fs.mkdirSync("results", { recursive: true });
fs.writeFileSync(
  "results/policy-comparison.json",
  JSON.stringify(rows, null, 2) + "\n",
);
console.table(
  rows.map(
    ({
      name,
      first,
      independentFirst,
      decisionsCompared,
      agree,
      distinctStates,
      treeNodes,
    }) => ({
      name,
      first,
      independentFirst,
      decisionsCompared,
      agree,
      distinctStates,
      treeNodes,
    }),
  ),
);
if (!rows.every((x) => x.agree)) process.exitCode = 1;
