// Independent checker. It imports nothing from src or dist, so a fault in the
// application cannot hide here. It reconstructs by permuting strips per column
// assignment and filtering afterwards, and plans without any memoisation.
//   node scripts/independent.cjs data/flood.json          compare the policy
//   node scripts/independent.cjs package exports/x.json   verify a finding
const fs = require("node:fs");
function permutations(list) {
  if (list.length < 2) return [list];
  return list.flatMap((x, i) =>
    permutations(list.filter((_, j) => j !== i)).map((p) => [x, ...p]),
  );
}
function truth(c, rows, q) {
  const at = {};
  rows.forEach((row, r) => row.forEach((t, k) => (at[t.id] = { r, k, t })));
  if (q.kind === "upper") return at[q.a].r === 0;
  if (q.kind === "turned") return at[q.a].t.minus;
  const together = at[q.a].r === at[q.b].r;
  return q.kind === "same" ? together : together && at[q.a].k < at[q.b].k;
}
function reconstruct(c) {
  const out = [];
  const rest = c.fragments.filter((f) => f.id !== "A" && f.id !== "B");
  const by = (id) => c.fragments.find((f) => f.id === id);
  // Choose an unordered pair per column, then both row orders.
  const columns = [[["A", "B"]]];
  for (let k = 1; k < c.length; k++) {
    const fit = rest.filter((f) => f.slots.includes(k)).map((f) => f.id);
    columns.push(
      fit.flatMap((a) => fit.filter((b) => b !== a).map((b) => [a, b])),
    );
  }
  const faces = (id) =>
    (by(id).turn ? [false, true] : [false]).map((minus) => ({
      id,
      minus,
      words: by(id).words,
      l: by(id).marks[+minus],
      r: by(id).marks[1 - minus],
    }));
  const inner = (x, y) =>
    !"^$".includes(x) &&
    !"^$".includes(y) &&
    (x === y || x === "?" || y === "?");
  const legal = (row) =>
    row[0].l === "^" &&
    row.at(-1).r === "$" &&
    row.every((t, i) => !i || inner(row[i - 1].r, t.l));
  const turnings = (ids) =>
    ids.reduce(
      (rows, id) => rows.flatMap((r) => faces(id).map((f) => [...r, f])),
      [[]],
    );
  const pick = (k, used, up, down) => {
    if (k === c.length) {
      for (const u of turnings(up).filter(legal))
        for (const d of turnings(down).filter(legal)) {
          const rows = [u, d];
          const boxes = new Set(
            c.cards
              .filter((q) => truth(c, rows, q) !== q.yes)
              .map((q) => q.box),
          );
          if (boxes.size <= c.allowance)
            out.push({
              key: rows
                .map((r) =>
                  r.map((t) => t.id + (t.minus ? "-" : "+")).join("."),
                )
                .join("/"),
              lines: rows.map((r) => r.map((t) => t.words).join(" ")),
              denial: truth(c, rows, { kind: "same", a: "Q", b: "N" }),
              says: Object.fromEntries(
                c.tests.map((t) => [t.id, truth(c, rows, t) ? "yes" : "no"]),
              ),
            });
        }
      return;
    }
    for (const [a, b] of columns[k])
      if (!used.includes(a) && !used.includes(b))
        pick(k + 1, [...used, a, b], [...up, a], [...down, b]);
  };
  pick(0, [], [], []);
  return out;
}
const product = (set) => {
  const d = set.filter((w) => w.denial).length;
  return d * (set.length - d);
};
// Builds the whole chosen tree, then values it by walking its leaves.
function grow(c, set, budget, patches, used, blank, tally) {
  tally.nodes++;
  const settle = {
    id: "STOP",
    leaves: [{ pr: 1, pairs: product(set), cost: 0 }],
  };
  let best = settle;
  const all = [settle];
  if (product(set))
    for (const t of c.tests) {
      if (used.includes(t.id) || t.cost > budget) continue;
      if (t.patches.some((p) => patches.includes(p))) continue;
      const go = (s, b) =>
        grow(
          c,
          s,
          budget - t.cost,
          [...patches, ...t.patches],
          [...used, t.id],
          b,
          tally,
        );
      const leaves = [];
      const hang = (pr, child) =>
        child.leaves.forEach((l) =>
          leaves.push({ pr: pr * l.pr, pairs: l.pairs, cost: l.cost + t.cost }),
        );
      for (const a of ["yes", "no"]) {
        const s = set.filter((w) => w.says[t.id] === a);
        if (s.length)
          hang(((blank ? 0.8 : 1) * s.length) / set.length, go(s, blank).best);
      }
      if (blank) hang(0.2, go(set, false).best);
      const plan = { id: t.id, leaves };
      all.push(plan);
      if (wins(plan, best)) best = plan;
    }
  return { best, all };
}
const value = (plan) =>
  (plan.v ??= {
    id: plan.id,
    worst: Math.max(...plan.leaves.map((l) => l.pairs)),
    expected: plan.leaves.reduce((n, l) => n + l.pr * l.pairs, 0),
    cost: plan.leaves.reduce((n, l) => n + l.pr * l.cost, 0),
  });
function wins(a, b) {
  const x = value(a),
    y = value(b),
    e = 1e-9;
  if (x.worst !== y.worst) return x.worst < y.worst;
  if (Math.abs(x.expected - y.expected) > e) return x.expected < y.expected;
  if (Math.abs(x.cost - y.cost) > e) return x.cost < y.cost;
  return y.id !== "STOP" && (x.id === "STOP" || x.id < y.id);
}
function policy(c, readings = [], pending = "", budget) {
  const done = [...readings.map((r) => r.test), pending].filter(Boolean);
  const spent = c.tests.filter((t) => done.includes(t.id));
  const set = reconstruct(c).filter((w) =>
    readings.every((r) => r.answer === "blank" || w.says[r.test] === r.answer),
  );
  const tally = { nodes: 0 };
  const began = performance.now();
  const { best, all } = grow(
    c,
    set,
    budget ?? c.budget - spent.reduce((n, t) => n + t.cost, 0),
    spent.flatMap((t) => t.patches),
    done,
    !readings.some((r) => r.answer === "blank"),
    tally,
  );
  return {
    first: best.id,
    options: all.map(value).sort((a, b) => (a.id < b.id ? -1 : 1)),
    nodes: tally.nodes,
    milliseconds: performance.now() - began,
  };
}
function verify(pack) {
  const c = pack.collection,
    readings = pack.state.readings,
    x = pack.explanation;
  const all = reconstruct(c);
  const left = (list) =>
    all.filter((w) =>
      list.every((r) => r.answer === "blank" || w.says[r.test] === r.answer),
    );
  const name = (set) =>
    !set.length
      ? "Conflict"
      : set.every((w) => w.denial)
        ? "Denied"
        : set.some((w) => w.denial)
          ? "Disputed"
          : "Affirmed";
  const subsets = (list) =>
    list.reduce((s, r) => s.concat(s.map((t) => [...t, r])), [[]]);
  const first = (ok) =>
    subsets(readings.filter((r) => r.answer !== "blank"))
      .filter(ok)
      .map((s) => s.map((r) => r.test).sort())
      .sort((a, b) =>
        a.length !== b.length
          ? a.length - b.length
          : a.join() < b.join()
            ? -1
            : 1,
      )[0] ?? null;
  const finding = name(left(readings));
  const report = {
    finding,
    matches: finding === pack.state.finding.verdict,
    arrangements: left(readings).length,
  };
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  if (finding === "Conflict") {
    report.core = first((s) => !left(s).length);
    report.withdrawal = first(
      (s) => left(readings.filter((r) => !s.includes(r))).length,
    );
    report.matches &&=
      eq(report.core, x.core.set) && eq(report.withdrawal, x.withdrawal.set);
  } else if (finding === "Disputed") {
    const s = pack.state.finding.strongest;
    const has = (k, d) =>
      left(readings).some((w) => w.key === k && w.denial === d);
    report.matches &&= has(s.denial.key, true) && has(s.affirmation.key, false);
  } else {
    report.minimum = first((s) => name(left(s)) === finding);
    const against = all.filter((w) => w.denial !== (finding === "Denied"));
    report.oppositeExcluded = against.every((w) => {
      const e = x.eliminated.find((e) => e.key === w.key);
      const r = e && readings.find((r) => r.test === e.by);
      return r && w.says[r.test] !== r.answer;
    });
    report.matches &&=
      eq(report.minimum, x.minimum.set) && report.oppositeExcluded;
  }
  return report;
}
module.exports = { reconstruct, policy, verify, permutations };
if (require.main === module) {
  const json = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
  if (process.argv[2] === "package") {
    const report = verify(json(process.argv[3]));
    console.log(JSON.stringify(report, null, 2));
    if (!report.matches) process.exitCode = 1;
  } else
    console.log(
      JSON.stringify(
        policy(json(process.argv[2] || "data/flood.json")),
        null,
        2,
      ),
    );
}
