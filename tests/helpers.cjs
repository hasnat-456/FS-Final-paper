const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
let port = 20000 + (process.pid % 20000);
/** Starts the compiled service on a free local port with its own database. */
async function serve(env = {}) {
  const at = port++;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "palimpsest-"));
  const child = spawn(process.execPath, ["dist/main.js"], {
    env: {
      ...process.env,
      DATABASE_URL: "",
      REDIS_URL: "",
      DB_FILE: path.join(dir, "test.sqlite"),
      PORT: String(at),
      HOST: "127.0.0.1",
      ...env,
    },
    stdio: ["ignore", "ignore", "pipe"],
  });
  let errors = "";
  child.stderr.on("data", (d) => (errors += d));
  const base = "http://127.0.0.1:" + at;
  for (let i = 0; ; i++) {
    if (
      await fetch(base + "/health").then(
        (r) => r.ok,
        () => false,
      )
    )
      break;
    if (child.exitCode !== null || i > 150)
      throw Error("No service: " + errors);
    await new Promise((r) => setTimeout(r, 100));
  }
  const call = async (role, url, body, headers = {}) => {
    const r = await fetch(base + "/" + url, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        "Content-Type": "application/json",
        ...(role ? { Authorization: "Bearer " + tokens[role] } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: r.status, body: await r.json(), headers: r.headers };
  };
  const tokens = {};
  for (const name of ["curator", "examiner", "historian"])
    tokens[name] = (
      await call(null, "login", {
        name,
        password:
          process.env[name.toUpperCase() + "_PASSWORD"] || name + "-local",
      })
    ).body.token;
  let n = 0;
  return {
    base,
    call,
    tokens,
    /** Runs accepted commands in order and returns the last reply. */
    async play(id, commands, from = 0) {
      let last;
      for (const c of commands) {
        const role = ["record", "revise"].includes(c.action)
          ? "examiner"
          : c.action === "publish"
            ? "historian"
            : "curator";
        last = await call(role, "api/folio/" + id, {
          ...c,
          key: "k" + ++n,
          version: from++,
        });
        if (last.status !== 201) throw Error(JSON.stringify(last.body));
      }
      return last.body;
    },
    async stop() {
      const gone = new Promise((r) => child.once("exit", r));
      child.kill();
      await gone;
      return dir;
    },
  };
}
module.exports = { serve };
