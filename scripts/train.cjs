// The single training command. Deterministic: no sampling, so no seed is used.
// 1. Fit three methods on batches 1-75.  2. Choose by Brier on batches 76-90.
// 3. Refit on batches 1-90.  Batches 91-120 are never read here.
const fs = require("node:fs");
const { createHash } = require("node:crypto");
const { estimate, transform } = require("../dist/seams");
const source = fs.readFileSync("data/archive.json");
const rows = JSON.parse(source);
const SCALE = [100, 100, 25];
const between = (a, b) => rows.filter((r) => r.batch >= a && r.batch <= b);
const mean = (a) => a.reduce((n, v) => n + v, 0) / a.length;
const brier = (e, data) =>
  mean(data.map((r) => (estimate(e, r, SCALE) - r.joined) ** 2));

const constant = (data) => ({
  kind: "constant",
  p: mean(data.map((r) => r.joined)),
});

// Newton's method for the log-likelihood, with a tiny ridge for stability.
function logit(data, ridge = 1e-6) {
  const w = [0, 0, 0, 0];
  for (let round = 0; round < 50; round++) {
    const g = w.map((v) => -ridge * v);
    const h = w.map((_, i) => w.map((_, j) => (i === j ? ridge : 0)));
    for (const r of data) {
      const x = [1, ...transform(r, SCALE)];
      const p = 1 / (1 + Math.exp(-x.reduce((n, v, i) => n + v * w[i], 0)));
      x.forEach((v, i) => {
        g[i] += v * (r.joined - p);
        x.forEach((u, j) => (h[i][j] += v * u * p * (1 - p)));
      });
    }
    const step = solve(h, g);
    step.forEach((v, i) => (w[i] += v));
    if (Math.max(...step.map(Math.abs)) < 1e-12) break;
  }
  return { kind: "logit", w };
}
function solve(a, b) {
  const m = a.map((row, i) => [...row, b[i]]);
  for (let i = 0; i < m.length; i++) {
    let p = i;
    for (let r = i + 1; r < m.length; r++)
      if (Math.abs(m[r][i]) > Math.abs(m[p][i])) p = r;
    [m[i], m[p]] = [m[p], m[i]];
    for (let r = 0; r < m.length; r++)
      if (r !== i) {
        const f = m[r][i] / m[i][i];
        for (let c = i; c <= m.length; c++) m[r][c] -= f * m[i][c];
      }
  }
  return m.map((row, i) => row[m.length] / row[i]);
}

// A small regression tree: squared error splits, Laplace-smoothed leaves.
function tree(data, depth, leaf = 40) {
  const build = (part, d) => {
    const n = part.length,
      sum = part.reduce((a, r) => a + r.joined, 0);
    const node = { p: (sum + 1) / (n + 2), n };
    if (!d || n < 2 * leaf) return node;
    let best = null;
    for (let f = 0; f < 3; f++) {
      const s = part
        .map((r) => ({ x: transform(r, SCALE)[f], y: r.joined }))
        .sort((a, b) => a.x - b.x);
      let left = 0;
      for (let i = 1; i < n; i++) {
        left += s[i - 1].y;
        if (s[i].x === s[i - 1].x || i < leaf || n - i < leaf) continue;
        const gain = left ** 2 / i + (sum - left) ** 2 / (n - i);
        if (!best || gain > best.gain + 1e-12)
          best = { gain, feature: f, at: (s[i].x + s[i - 1].x) / 2 };
      }
    }
    if (!best) return node;
    const low = part.filter(
      (r) => transform(r, SCALE)[best.feature] <= best.at,
    );
    const high = part.filter((r) => !low.includes(r));
    return {
      feature: best.feature,
      at: best.at,
      low: build(low, d - 1),
      high: build(high, d - 1),
    };
  };
  return { kind: "tree", root: build(data, depth) };
}

const fit = between(1, 75),
  dev = between(76, 90);
const depths = [2, 3, 4].map((d) => ({ d, brier: brier(tree(fit, d), dev) }));
const depth = depths.reduce((a, b) => (b.brier < a.brier ? b : a)).d;
const methods = {
  constant,
  logit: (d) => logit(d),
  tree: (d) => tree(d, depth),
};
const development = Object.fromEntries(
  Object.entries(methods).map(([k, f]) => [k, brier(f(fit), dev)]),
);
const kind = Object.keys(development).reduce((a, b) =>
  development[b] < development[a] ? b : a,
);
const all = between(1, 90);
const model = {
  version: kind + "-2",
  kind,
  w: logit(all).w,
  constant: constant(all).p,
  tree: tree(all, depth).root,
  scale: SCALE,
  features: ["ink", "fibres", "gap"],
  transformations: [
    "ink = (100 - |ink a - ink b|) / 100",
    "fibres = (100 - |fibres a - fibres b|) / 100",
    "gap = |level a - level b| / 25",
  ],
  seed: null,
  training: {
    command: "npm run train",
    data: "data/archive.json",
    sha256: createHash("sha256")
      .update(source.toString("utf8").replace(/\r\n/g, "\n"))
      .digest("hex"),
    fit: { batches: [1, 75], rows: fit.length },
    development: { batches: [76, 90], rows: dev.length },
    refit: { batches: [1, 90], rows: all.length },
    reserved: { batches: [91, 120], rows: between(91, 120).length },
    fittedOnFit: { constant: constant(fit).p, w: logit(fit).w },
    developmentBrier: development,
    treeDepths: depths,
  },
};
fs.writeFileSync("data/model.json", JSON.stringify(model, null, 2) + "\n");
console.log(
  JSON.stringify(
    { kind, w: model.w, constant: model.constant, ...model.training },
    null,
    2,
  ),
);
