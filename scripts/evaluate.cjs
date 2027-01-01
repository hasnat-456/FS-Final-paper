// Final evaluation on batches 91-120. With BASE_URL set, also compares the
// running API with the local predictor.
const fs = require("node:fs");
const rows = require("../data/archive.json");
const { estimate, estimator } = require("../dist/seams");
const { probability } = require("../dist/evidence");
const model = require("../data/model.json");
const test = rows.filter((r) => r.batch > 90);
const mean = (a) => (a.length ? a.reduce((n, v) => n + v, 0) / a.length : null);
function summary(kind) {
  const e = estimator(model, kind);
  const bins = Array.from({ length: 5 }, () => []);
  const errors = test.map((row) => {
    const p = estimate(e, row, model.scale);
    bins[Math.min(4, Math.floor(p * 5))].push({ p, y: row.joined });
    return (p - row.joined) ** 2;
  });
  return {
    n: errors.length,
    brier: mean(errors),
    predicted: mean(bins.flat().map((s) => s.p)),
    observed: mean(test.map((s) => s.joined)),
    bands: bins.map((b, i) => ({
      band: `[${(i / 5).toFixed(1)}, ${((i + 1) / 5).toFixed(1)}${i === 4 ? "]" : ")"}`,
      n: b.length,
      predicted: mean(b.map((s) => s.p)),
      observed: mean(b.map((s) => s.y)),
    })),
  };
}
async function run() {
  const report = {
    batches: [91, 120],
    operational: model.kind,
    constant: summary("constant"),
    logit: summary("logit"),
    tree: summary("tree"),
  };
  if (process.env.BASE_URL) {
    const { login, request } = require("./rehearsal.cjs");
    const token = await login("curator");
    let worst = 0;
    const sample = test.filter((_, i) => i % 9 === 0);
    for (const r of sample) {
      const live = await request(
        `api/seam?ink=${r.ink}&fibres=${r.fibres}&gap=${r.gap}`,
        token,
      );
      worst = Math.max(worst, Math.abs(live.p - probability(r)));
    }
    report.api = { compared: sample.length, largestDifference: worst };
    if (worst > 1e-12) process.exitCode = 1;
  }
  fs.mkdirSync("results", { recursive: true });
  fs.writeFileSync(
    "results/evaluation.json",
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(JSON.stringify(report, null, 2));
}
run();
