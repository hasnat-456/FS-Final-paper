// Commits current edits, refreshes MANIFEST.json and rebuilds the ZIP.
const { execFileSync } = require("node:child_process");
const git = (...a) => execFileSync("git", a, { encoding: "utf8" });
const name = process.argv[2] || "241814";
git("add", "-A");
execFileSync(process.execPath, ["scripts/manifest.cjs"], { stdio: "inherit" });
git("add", "MANIFEST.json");
if (git("status", "--porcelain").trim())
  git("commit", "-m", "Update submission records");
git("archive", "--format=zip", "-o", name + ".zip", "HEAD");
console.log("Ready: " + require("node:path").resolve(name + ".zip"));
