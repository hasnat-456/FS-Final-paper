// Fills docs/report.html from the recorded results and prints docs/REPORT.pdf.
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const json = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const ev = json("results/evaluation.json"),
  model = json("data/model.json");
const ok = json("results/load-healthy.json"),
  cut = json("results/load-interrupted.json");
const on = json("results/cache-redis-on.json"),
  off = json("results/cache-redis-off.json");
const restore = json("results/restore.json");
const policy = json("results/dossier-hearing.json")[1].policy;
const appeal = json("results/dossier-appeal.json"),
  pack = json("results/appeal.package.json");
const n = (v, d = 4) =>
  v == null ? "none" : Number.isInteger(v) ? String(v) : v.toFixed(d);
const row = (...c) => "<tr>" + c.map((x) => `<td>${x}</td>`).join("") + "</tr>";
const names = {
  constant: "Constant fraction",
  logit: "Logistic regression",
  tree: "Decision tree, depth 4",
};
const ms = (v) => v.toFixed(0) + " ms";
const both = (label, f) => row(label, f(ok), f(cut));
const times = (c) =>
  `cold ${n(c.coldMedianMs, 1)}, warm ${n(c.warmMedianMs, 1)}, after a commit ${n(c.afterCommitMedianMs, 1)} ms`;
const fill = {
  ASHT: appeal[0].transcriptions,
  MODELS: Object.entries(names)
    .map(([k, v]) =>
      row(
        v,
        n(model.training.developmentBrier[k]),
        n(ev[k].brier),
        n(ev[k].predicted, 3),
        n(ev[k].observed, 3),
      ),
    )
    .join(""),
  BANDS: ev.logit.bands
    .map((b) => row(b.band, b.n, n(b.predicted, 3), n(b.observed, 3)))
    .join(""),
  W0: n(model.w[0]),
  W1: n(model.w[1]),
  W2: n(model.w[2]),
  W3: n(model.w[3]),
  APIDIFF: ev.api.largestDifference,
  POLICY: policy
    .map((p) => row(p.id, p.worst, n(p.expected, 2), n(p.cost, 2)))
    .join(""),
  LABEL: pack.label,
  CPU: ok.hardware.cpu.trim(),
  CORES: ok.hardware.logicalCpus,
  MEM: ok.hardware.memoryGiB,
  CACHE: `With Redis: ${times(on)}. Without: ${times(off)}`,
  OFF: off.decisionsAccepted,
  RESTORE: `${restore.folios} folios and ${restore.decisions} decisions replayed, ${restore.divergent.length} divergent`,
  LOAD: [
    both("Throughput", (r) => n(r.throughputPerSecond, 0) + " per second"),
    both(
      "Live reads, p50 / p95",
      (r) => ms(r.liveReads.p50ms) + " / " + ms(r.liveReads.p95ms),
    ),
    both(
      "Decisions, p50 / p95",
      (r) => ms(r.decisions.p50ms) + " / " + ms(r.decisions.p95ms),
    ),
    both(
      "Decisions in the journal",
      (r) => `${r.reconciliation.journalKeys} of ${r.decisions.n}`,
    ),
    both("Deliberate conflicts (409)", (r) => r.deliberateConflicts),
    both(
      "Unexpected failures",
      (r) =>
        `${r.unexpectedFailures} (${(100 * r.unexpectedRate).toFixed(1)}%)`,
    ),
    both(
      "Requests by replica",
      (r) => `east ${r.replicas.east}, west ${r.replicas.west}`,
    ),
  ].join(""),
};
const html = fs
  .readFileSync("docs/report.html", "utf8")
  .replace(/@([A-Z0-9]+)@/g, (_, k) => {
    if (!(k in fill)) throw Error("No value for " + k);
    return fill[k];
  });
fs.mkdirSync(".tmp", { recursive: true });
fs.writeFileSync(".tmp/report.html", html);
const chrome = [
  process.env.CHROME,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/usr/bin/google-chrome",
].find((f) => f && fs.existsSync(f));
execFileSync(
  chrome,
  [
    "--headless",
    "--disable-gpu",
    "--no-first-run",
    "--user-data-dir=" + path.resolve(".tmp/profile"),
    "--no-pdf-header-footer",
    "--print-to-pdf=" + path.resolve("docs/REPORT.pdf"),
    "file:///" + path.resolve(".tmp/report.html").replace(/\\/g, "/"),
  ],
  { stdio: "ignore", timeout: 60000 },
);
console.log("docs/REPORT.pdf", fs.statSync("docs/REPORT.pdf").size);
