// Writes MANIFEST.json: size and SHA-256 of every submitted file.
const fs = require("node:fs");
const { createHash } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const files = execFileSync("git", ["ls-files"], { encoding: "utf8" })
  .split("\n")
  .filter((f) => f && f !== "MANIFEST.json")
  .sort();
const list = files.map((path) => {
  const body = fs.readFileSync(path);
  return {
    path,
    bytes: body.length,
    sha256: createHash("sha256").update(body).digest("hex"),
  };
});
fs.writeFileSync(
  "MANIFEST.json",
  JSON.stringify({ files: list.length, list }, null, 1) + "\n",
);
console.log(list.length + " files listed");
