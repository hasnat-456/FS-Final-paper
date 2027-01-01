// Expected values come from scripts/independent.cjs, which shares no code with
// the application, or were worked out by hand as noted.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { Engine, join, probability, holds } = require("../dist/evidence");
const { Planner, better } = require("../dist/planning");
const { validateCollection } = require("../dist/catalogue");
const { estimate } = require("../dist/seams");
const { opening, decide, view } = require("../dist/folio");
const { reconstruct, policy, verify } = require("../scripts/independent.cjs");
const { synthetic } = require("../scripts/synthetic.cjs");
const { replay } = require("../scripts/replay.cjs");
const flood = require("../data/flood.json");
const ash = require("../data/ash.json");
const model = require("../data/model.json");
const archive = require("../data/archive.json");
const rd = (test, answer) => ({ test, answer, revision: 1 });
const F = new Engine(flood, model),
  A = new Engine(ash, model);
const close = (a, b) => assert.ok(Math.abs(a - b) <= 1e-9, `${a} is not ${b}`);
const keys = (list) => list.map((w) => w.key).sort();
const play = (list) => {
  let s = opening();
  const journal = [];
  for (const [actor, action, extra] of list) {
    const command = {
      key: "k" + s.version,
      version: s.version,
      action,
      ...extra,
    };
    s = decide(s, command, actor);
    journal.push({ version: s.version, actor, command, snapshot: s });
  }
  return { s, journal };
};
const study = [["curator", "open"]];

test("edge rule: an unknown mark never stands in for a margin", () => {
  assert.ok(join("?", "a") && join("a", "?") && join("?", "?"));
  for (const m of ["^", "$"])
    assert.ok(!join(m, "?") && !join("?", m) && !join(m, m));
});
test("every flood arrangement matches the independent reconstruction", () => {
  const other = reconstruct(flood);
  assert.deepEqual(keys(F.worlds), keys(other));
  assert.equal(new Set(keys(F.worlds)).size, F.worlds.length);
});
test("every ash arrangement matches the independent reconstruction", () =>
  assert.deepEqual(keys(A.worlds), keys(reconstruct(ash))));
test("twelve seeded synthetic folios match the independent reconstruction", () => {
  for (let seed = 1; seed <= 12; seed++) {
    const c = synthetic(seed);
    assert.deepEqual(
      keys(new Engine(c, model).worlds),
      keys(reconstruct(c)),
      "seed " + seed,
    );
  }
});
test("strips printed with the same words stay physically distinct", () => {
  assert.equal(F.worlds.length, 32);
  assert.equal(F.analyse([]).transcriptions, 4);
});
test("reversal swaps the edge marks and only reversible strips turn", () => {
  const key = F.worlds[0].key;
  assert.equal(F.examine(key, []).admitted, true);
  const turned = F.examine(key.replace("Q+", "Q-"), []);
  assert.ok(turned.reasons.some((r) => r.includes("Q cannot be reversed")));
  const o = F.examine(key.replace("O+", "O-"), []);
  assert.ok(!o.reasons.some((r) => r.includes("O cannot be reversed")));
});
test("examine names repeated, missing and misplaced strips", () => {
  const { reasons } = F.examine("A+.Q+.Q+.N+.O+.G+/B+.W+.E+.I+.P+.H+", []);
  assert.ok(reasons.includes("Q is used more than once"));
  assert.ok(reasons.includes("D is not placed"));
  assert.ok(reasons.includes("Q is not permitted in column 2"));
});
test("a before claim needs one shared row", () => {
  const t = (id) => ({ id, reverse: false });
  const rows = [
    [t("A"), t("Q")],
    [t("B"), t("N")],
  ];
  assert.equal(holds(rows, { kind: "before", a: "A", b: "N" }), false);
  assert.equal(holds(rows, { kind: "before", a: "A", b: "Q" }), true);
  assert.equal(holds(rows, { kind: "before", a: "Q", b: "A" }), false);
});
test("two disagreeing cards in one box use one allowance", () => {
  const w = F.worlds.find((w) => w.disputes.some((d) => d.cards.length === 2));
  assert.ok(w);
  assert.equal(w.rejected.length, 1);
});
test("scores sum clamped natural logs over the ten internal seams", () => {
  for (const w of F.worlds) {
    assert.equal(w.seams.length, 10);
    close(
      w.score,
      w.seams.reduce((n, s) => n + Math.log(s.p), 0),
    );
  }
});
test("ranking is by score, then ASCII key, and weights sum to one", () => {
  for (let i = 1; i < F.worlds.length; i++) {
    const [a, b] = [F.worlds[i - 1], F.worlds[i]];
    assert.ok(a.score > b.score || (a.score === b.score && a.key < b.key));
  }
  const e = F.worlds.map((w) => Math.exp(w.score - F.worlds[0].score));
  const mass = e.reduce((a, b) => a + b);
  close(
    F.analyse([]).confidence,
    e.reduce((n, x, i) => n + (F.worlds[i].denied ? x / mass : 0), 0),
  );
});
test("the constant model changes weights but not the finding", () => {
  const f = F.analyse([]);
  close(f.constant.confidence, 0.5);
  const flat = new Engine(flood, { ...model, kind: "constant" }).analyse([]);
  for (const k of ["verdict", "total", "negative", "positive", "pairs"])
    assert.equal(flat[k], f[k]);
});
test("the model reserves whole batches and the API uses its transforms", () => {
  assert.deepEqual(model.training.refit, { batches: [1, 90], rows: 1620 });
  const s = { ink: 80, fibres: 60, gap: 5 };
  const z = model.w[0] + model.w[1] * 0.8 + model.w[2] * 0.6 + model.w[3] * 0.2;
  close(probability(s), 1 / (1 + Math.exp(-z)));
});
test("the fitted logistic model satisfies its likelihood equations", () => {
  const rows = archive.filter((r) => r.batch <= 90);
  for (const f of [() => 1, (r) => r.ink / 100, (r) => r.gap / 25])
    assert.ok(
      Math.abs(
        rows.reduce(
          (n, r) =>
            n + f(r) * (r.joined - estimate({ kind: "logit", w: model.w }, r)),
          0,
        ),
      ) < 1e-3,
    );
});
test("the flood policy agrees with an unmemoised independent tree", () => {
  const p = new Planner(F),
    mine = p.choices(p.start({ budget: 4, readings: [] }), 0);
  const other = policy(flood);
  assert.equal(mine[0].id, other.first);
  assert.equal(mine.length, other.options.length);
  for (const o of other.options) {
    const m = mine.find((c) => c.id === o.id);
    assert.equal(m.worst, o.worst);
    close(m.expected, o.expected);
    close(m.cost, o.cost);
  }
});
test("ten synthetic policies agree with the independent tree", () => {
  for (let seed = 30; seed < 40; seed++) {
    const c = synthetic(seed),
      p = new Planner(new Engine(c, model));
    const mine = p.choices(p.start({ budget: c.budget, readings: [] }), 0);
    const other = policy(c);
    assert.equal(mine[0].id, other.first, "seed " + seed);
    for (const o of other.options)
      close(mine.find((m) => m.id === o.id).expected, o.expected);
  }
});
test("branch probabilities follow the 0.20 blank convention", () => {
  const p = new Planner(F);
  const at = (readings) =>
    Object.fromEntries(
      p
        .choices(p.start({ budget: 3, readings }), 0)
        .find((c) => c.id === "T6")
        .branches.map((b) => [b.answer, b.probability]),
    );
  const open = at([]);
  close(open.blank, 0.2);
  close(open.yes + open.no, 0.8);
  const used = at([rd("T4", "blank")]);
  assert.equal(used.blank, undefined);
  close(used.yes + used.no, 1);
});
test("ties use the tolerance, then STOP, then the identifier", () => {
  const v = (id, worst, expected, cost) => ({ id, worst, expected, cost });
  assert.ok(better(v("T2", 1, 1 + 5e-10, 1), v("T1", 1, 1, 2)) < 0);
  assert.ok(better(v("STOP", 1, 1, 0), v("A1", 1, 1, 0)) < 0);
  assert.ok(better(v("T1", 1, 1, 1), v("T2", 1, 1, 1)) < 0);
  assert.ok(better(v("T9", 0, 9, 9), v("T1", 1, 0, 0)) < 0);
});
test("the optimal policy never has a worse worst case than cheapest-first", () => {
  const p = new Planner(F),
    s = p.start({ budget: 4, readings: [] });
  assert.ok(p.solve(s).worst <= p.cheapest(s).worst);
});
test("a blank still consumes credits and patches", () => {
  const { s } = play([
    ...study,
    ["curator", "authorise", { test: "T4" }],
    ["examiner", "record", { test: "T4", answer: "blank" }],
  ]);
  assert.equal(s.budget, 3);
  assert.deepEqual(view(s).patches.used, ["N1", "O1"]);
  assert.ok(!view(s).available.includes("T2"));
  assert.equal(view(s).finding.total, 32);
});
test("only one blank is accepted", () => {
  const steps = [
    ...study,
    ["curator", "authorise", { test: "T4" }],
    ["examiner", "record", { test: "T4", answer: "blank" }],
    ["curator", "authorise", { test: "T6" }],
  ];
  assert.throws(
    () =>
      play([...steps, ["examiner", "record", { test: "T6", answer: "blank" }]]),
    /one blank/,
  );
});
test("corrections need a reason, an opposite answer and a real reading", () => {
  const read = (answer) => [
    ...study,
    ["curator", "authorise", { test: "T4" }],
    ["examiner", "record", { test: "T4", answer }],
  ];
  const fix = (answer, reason) => [
    "examiner",
    "revise",
    { test: "T4", answer, reason },
  ];
  assert.throws(
    () => play([...read("yes"), fix("no", "  ")]),
    /requires reason/,
  );
  assert.throws(
    () => play([...read("yes"), fix("yes", "again")]),
    /must change/,
  );
  assert.throws(() => play([...read("blank"), fix("yes", "seen")]), /blank/);
  const { s } = play([...read("yes"), fix("no", "Second look")]);
  assert.deepEqual(s.readings, [{ test: "T4", answer: "no", revision: 2 }]);
  assert.equal(s.budget, 3);
});
test("hearing: both readings are needed for the affirmation", () => {
  const all = [rd("T4", "yes"), rd("T5", "no")];
  assert.equal(F.analyse(all).verdict, "Affirmed");
  const x = F.explain(all);
  assert.deepEqual(x.minimum.set, ["T4", "T5"]);
  assert.deepEqual(
    x.minimum.search.map((t) => t.tested),
    [1, 2, 1],
  );
  assert.equal(x.eliminated.length, 16);
});
test("appeal: core and withdrawal before and after the correction", () => {
  const before = [rd("L1", "yes"), rd("L2", "yes"), rd("L3", "no")];
  const x = A.explain(before);
  assert.equal(x.finding, "Conflict");
  const empty = (s) =>
    !A.survivors(before.filter((r) => s.includes(r.test))).length;
  assert.ok(empty(x.core.set));
  for (const id of x.core.set)
    assert.ok(!empty(x.core.set.filter((i) => i !== id)));
  assert.equal(x.withdrawal.set.length, 1);
  const after = before.map((r) => (r.test === "L3" ? rd("L3", "yes") : r));
  assert.notEqual(A.analyse(after).verdict, "Conflict");
});
test("all subsets of every finding pass the independent verifier", () => {
  const sets = [
    [F, []],
    [F, [rd("T4", "yes"), rd("T5", "no")]],
    [F, [rd("T4", "yes"), rd("T5", "yes")]],
    [A, [rd("L1", "yes"), rd("L2", "yes"), rd("L3", "no")]],
    [A, [rd("L1", "yes"), rd("L2", "yes"), rd("L3", "yes")]],
  ];
  for (const [e, readings] of sets)
    assert.ok(
      verify({
        collection: e.c,
        state: { readings, finding: e.analyse(readings) },
        explanation: e.explain(readings),
      }).matches,
    );
});
test("replay finds the earliest altered snapshot", () => {
  const { journal } = play([
    ...study,
    ["curator", "authorise", { test: "T4" }],
    ["examiner", "record", { test: "T4", answer: "yes" }],
  ]);
  assert.equal(replay(journal).divergence, null);
  const bad = structuredClone(journal);
  bad[1].snapshot.budget = 4;
  assert.equal(replay(bad).divergence.version, 2);
});
test("museum labels stay within ninety words for every outcome", () => {
  const { label } = require("../dist/folio");
  for (const readings of [
    [],
    [rd("T4", "yes"), rd("T5", "no")],
    [rd("T4", "yes"), rd("T5", "yes")],
    [rd("T6", "yes"), rd("T9", "blank")],
  ]) {
    const text = label({ ...opening(), readings });
    assert.ok(text.split(/\s+/).length <= 90);
    assert.match(text, /not a verdict/);
  }
});
test("invalid collections are refused with the reason", () => {
  const bad = (change) => () =>
    validateCollection({ ...structuredClone(flood), ...change });
  assert.throws(bad({ length: 8 }), /length/);
  assert.throws(bad({ budget: 7 }), /budget/);
  assert.throws(bad({ tests: [{ ...flood.tests[0], cost: 0 }] }), /cost/);
  assert.throws(bad({ cards: [{ ...flood.cards[0], b: "Z" }] }), /fragment b/);
});
test("each row must keep one subject and one qualifying word", () => {
  const edit = (change) => {
    const c = structuredClone(flood);
    change(Object.fromEntries(c.fragments.map((f) => [f.id, f])), c);
    return c;
  };
  const noWarden = edit((f) => (f.W.id = "Z"));
  noWarden.tests = noWarden.cards = [];
  assert.throws(() => validateCollection(noWarden), /missing W/);
  const swap = (x, y) =>
    edit((f, c) => {
      c.cards = [];
      c.tests = [];
      for (const s of c.fragments.filter((s) => !"AB".includes(s.id))) {
        s.marks = s.marks.endsWith("$") ? "?$" : "??";
      }
      const other = c.fragments.find((s) => s.slots[0] === 2);
      f[x].slots = [...f[x].slots, 2];
      other.slots = [...other.slots, f[x].slots[0]];
    });
  for (const [x, y] of [
    ["W", "Q"],
    ["I", "N"],
  ])
    assert.throws(() => new Engine(swap(x, y), model), /can share a row/);
});
