// Real PostgreSQL and Redis. Set TEST_DATABASE_URL and TEST_REDIS_URL to
// empty disposable services. Without them these cases are reported as skipped.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { Client } = require("pg");
const { createClient } = require("redis");
const { serve } = require("./helpers.cjs");
const url = process.env.TEST_DATABASE_URL,
  redis = process.env.TEST_REDIS_URL;
const skip =
  url && redis ? false : "TEST_DATABASE_URL and TEST_REDIS_URL are not set";
const passwords = Object.fromEntries(
  ["CURATOR", "EXAMINER", "HISTORIAN"].map((r) => [
    r + "_PASSWORD",
    r.toLowerCase() + "-local",
  ]),
);
const env = {
  DATABASE_URL: url,
  REDIS_URL: redis,
  JWT_SECRET: "integration-test-secret-".repeat(2),
  ...passwords,
};
const cmd = (key, version, action, rest) => ({ key, version, action, ...rest });
const run = "t" + Date.now().toString(36);
let east, west, sql;
before(async () => {
  if (skip) return;
  sql = new Client(url);
  await sql.connect();
  // Upgrade path: an inherited database that already holds one folio.
  const fs = require("node:fs");
  await sql.query(fs.readFileSync("ops/schema.sql", "utf8"));
  const old = {
    phase: "Study",
    version: 1,
    pending: "",
    budget: 4,
    readings: [],
  };
  await sql.query("INSERT INTO folio VALUES ($1,$2) ON CONFLICT DO NOTHING", [
    "inherited",
    JSON.stringify(old),
  ]);
  await sql.query(
    `INSERT INTO decision (folio,version,actor,key,command,snapshot,"at") VALUES ('inherited',1,'curator','old',$1,$2,'2026-12-01') ON CONFLICT DO NOTHING`,
    [JSON.stringify(cmd("old", 0, "open")), JSON.stringify(old)],
  );
  execFileSync(process.execPath, ["dist/migrate.js"], {
    env: { ...process.env, ...env },
  });
  [east, west] = [await serve(env), await serve(env)];
});
after(async () => {
  if (skip) return;
  await east.stop();
  await west.stop();
  await sql.end();
});
test(
  "migration upgrades an inherited folio and keeps its journal",
  { skip },
  async () => {
    const r = await east.call("curator", "api/folio/inherited");
    assert.equal(r.body.version, 1);
    assert.equal(
      (await east.call("curator", "api/folio/inherited/events")).body.length,
      1,
    );
  },
);
test(
  "competing first commands on two replicas accept exactly one",
  { skip },
  async () => {
    const p = "api/folio/" + run + "-first";
    const out = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        (i % 2 ? east : west).call("curator", p, cmd("c" + i, 0, "open")),
      ),
    );
    assert.equal(out.filter((r) => r.status === 201).length, 1);
    assert.equal(out.filter((r) => r.status === 409).length, 9);
  },
);
test("one key sent to both replicas commits once", { skip }, async () => {
  const p = "api/folio/" + run + "-key";
  const out = await Promise.all(
    [east, west, east, west].map((n) =>
      n.call("curator", p, cmd("one", 0, "open")),
    ),
  );
  assert.deepEqual(
    out.map((r) => r.status),
    [201, 201, 201, 201],
  );
  assert.equal(
    (
      await sql.query("SELECT count(*)::int n FROM decision WHERE folio=$1", [
        run + "-key",
      ])
    ).rows[0].n,
    1,
  );
});
test(
  "a held folio lock times out while another folio proceeds",
  { skip },
  async () => {
    const held = run + "-held";
    await sql.query("BEGIN");
    await sql.query("SELECT pg_advisory_xact_lock(hashtext($1))", [held]);
    const began = Date.now();
    const blocked = east.call(
      "curator",
      "api/folio/" + held,
      cmd("h", 0, "open"),
    );
    const free = await west.call(
      "curator",
      `api/folio/${run}-free`,
      cmd("f", 0, "open"),
    );
    assert.equal(free.status, 201);
    assert.ok(Date.now() - began < 2500);
    assert.equal((await blocked).status, 503);
    await sql.query("ROLLBACK");
    assert.equal(
      (await east.call("curator", "api/folio/" + held, cmd("h", 0, "open")))
        .status,
      201,
    );
  },
);
test("the journal refuses edits and deletions", { skip }, async () => {
  await assert.rejects(
    sql.query("UPDATE decision SET actor='curator'"),
    /append-only/,
  );
  await assert.rejects(sql.query("DELETE FROM decision"), /append-only/);
});
test(
  "cold, warm and post-commit reads agree across replicas",
  { skip },
  async () => {
    const id = run + "-cache",
      p = "api/folio/" + id;
    await east.call("curator", p, cmd("o", 0, "open"));
    const cold = (await east.call("curator", p)).body;
    const cache = createClient({ url: redis });
    await cache.connect();
    assert.ok(await cache.get(`view:${id}:1`));
    assert.ok((await cache.ttl(`view:${id}:1`)) > 0);
    await cache.close();
    assert.deepEqual((await west.call("curator", p)).body, cold);
    await west.call("curator", p, cmd("a", 1, "authorise", { test: "T4" }));
    assert.equal((await east.call("curator", p)).body.version, 2);
    assert.equal((await east.call("curator", p + "?at=1")).body.version, 1);
    assert.equal((await east.call("curator", p)).body.version, 2);
  },
);
test("decisions continue when Redis cannot be reached", { skip }, async () => {
  const alone = await serve({ ...env, REDIS_URL: "redis://127.0.0.1:1" });
  const r = await alone.call(
    "curator",
    `api/folio/${run}-alone`,
    cmd("o", 0, "open"),
  );
  assert.equal(r.status, 201);
  assert.equal(
    (await alone.call("curator", `api/folio/${run}-alone`)).body.version,
    1,
  );
  await alone.stop();
});
