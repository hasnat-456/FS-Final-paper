const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { serve } = require("./helpers.cjs");
const hearing = require("../data/hearing.json");
let s;
before(async () => (s = await serve()));
after(() => s.stop());
const cmd = (key, version, action, rest) => ({ key, version, action, ...rest });

test("401 without a token, with a forged token and with a bad password", async () => {
  assert.equal((await s.call(null, "api/collection")).status, 401);
  const forged = await s.call(null, "api/collection", undefined, {
    Authorization: "Bearer " + s.tokens.curator.slice(0, -4) + "AAAA",
  });
  assert.equal(forged.status, 401);
  const bad = await s.call(null, "login", {
    name: "curator",
    password: "wrong-password",
  });
  assert.equal(bad.status, 401);
});
test("400 for unknown fields, foreign payload, bad names and bad versions", async () => {
  const p = "api/folio/malformed";
  for (const body of [
    cmd("a", 0, "open", { colour: "red" }),
    cmd("a", 0, "open", { test: "T4" }),
    cmd("a", 0, "authorise"),
    cmd("a", "0", "open"),
    cmd("a b", 0, "open"),
  ])
    assert.equal(
      (await s.call("curator", p, body)).status,
      400,
      JSON.stringify(body),
    );
  assert.equal((await s.call("curator", "api/folio/Bad_Name")).status, 400);
  assert.equal((await s.call("curator", p + "?at=")).status, 400);
  assert.equal((await s.call("curator", p + "?at=1")).status, 400);
  assert.equal((await s.call("curator", p)).body.version, 0);
});
test("403 at the service for every wrong role", async () => {
  const p = "api/folio/roles";
  assert.equal((await s.call("examiner", p, cmd("a", 0, "open"))).status, 403);
  assert.equal((await s.call("historian", p, cmd("a", 0, "open"))).status, 403);
  assert.equal(
    (await s.call("curator", p, cmd("a", 0, "publish"))).status,
    403,
  );
  assert.equal((await s.call("curator", p + "/events")).body.length, 0);
});
test("errors carry the request identifier", async () => {
  const r = await s.call("curator", "api/folio/roles?at=x", undefined, {
    "X-Request-Id": "trace-12345678",
  });
  assert.equal(r.body.request, "trace-12345678");
  assert.equal(r.headers.get("x-request-id"), "trace-12345678");
});
test("a repeated command returns the original success after later commands", async () => {
  const p = "api/folio/repeat";
  const first = await s.call("curator", p, cmd("same", 0, "open"));
  await s.call("curator", p, cmd("next", 1, "authorise", { test: "T4" }));
  const again = await s.call("curator", p, cmd("same", 0, "open"));
  assert.equal(again.status, 201);
  assert.deepEqual(again.body, first.body);
  assert.equal((await s.call("curator", p + "/events")).body.length, 2);
});
test("a reused key with another meaning is a conflict", async () => {
  const p = "api/folio/reuse";
  await s.call("curator", p, cmd("o", 0, "open"));
  await s.call("curator", p, cmd("k", 1, "authorise", { test: "T4" }));
  assert.equal(
    (await s.call("curator", p, cmd("k", 1, "authorise", { test: "T5" })))
      .status,
    409,
  );
  assert.equal(
    (
      await s.call(
        "examiner",
        p,
        cmd("k", 2, "record", { test: "T4", answer: "no" }),
      )
    ).status,
    409,
  );
});
test("two commands on one version cannot both succeed", async () => {
  const p = "api/folio/race";
  await s.call("curator", p, cmd("o", 0, "open"));
  const out = await Promise.all(
    ["T4", "T5", "T6", "T7"].map((test) =>
      s.call("curator", p, cmd("r" + test, 1, "authorise", { test })),
    ),
  );
  assert.deepEqual(out.map((r) => r.status).sort(), [201, 409, 409, 409]);
  assert.equal((await s.call("curator", p)).body.version, 2);
});
test("a shared patch blocks a later inspection and changes nothing", async () => {
  const p = "api/folio/patch";
  await s.play("patch", hearing.slice(0, 3));
  const r = await s.call(
    "curator",
    p,
    cmd("p", 3, "authorise", { test: "T2" }),
  );
  assert.equal(r.status, 409);
  const now = (await s.call("curator", p)).body;
  assert.equal(now.version, 3);
  assert.equal(now.budget, 3);
});
test("hearing rehearsal publishes an immutable affirmation", async () => {
  const done = await s.play("hearing", hearing);
  assert.equal(done.phase, "Published");
  assert.equal(done.finding.verdict, "Affirmed");
  assert.ok(done.label.split(/\s+/).length <= 90);
  const r = await s.call(
    "examiner",
    "api/folio/hearing",
    cmd("x", 7, "revise", { test: "T4", answer: "no", reason: "late" }),
  );
  assert.equal(r.status, 409);
});
test("historical versions keep the evidence then in force", async () => {
  await s.play("past", [
    ...hearing.slice(0, 3),
    { action: "revise", test: "T4", answer: "no", reason: "Second look" },
  ]);
  const at = async (v) =>
    (await s.call("historian", "api/folio/past?at=" + v)).body;
  assert.deepEqual((await at(0)).readings, []);
  assert.equal((await at(3)).readings[0].answer, "yes");
  assert.equal((await at(4)).readings[0].answer, "no");
  assert.equal((await at(4)).readings[0].revision, 2);
  const plan = (await s.call("historian", "api/folio/past/plan?at=0")).body;
  assert.equal(plan.preferred, "T6");
});
test("comparisons and packages never change the official record", async () => {
  const p = "api/folio/hearing";
  const blank = (await s.call("historian", p + "/analysis?blank=T5")).body;
  assert.equal(blank.verdict, "Disputed");
  const wide = (await s.call("historian", p + "/analysis?allowance=3")).body;
  assert.ok(wide.total > 0);
  const pack = (await s.call("historian", p + "/package")).body;
  assert.equal(pack.journal.length, 7);
  assert.ok(!/Bearer|password|eyJ/.test(JSON.stringify(pack)));
  assert.equal((await s.call("historian", p)).body.version, 7);
  const { verify } = require("../scripts/independent.cjs");
  const { replay } = require("../scripts/replay.cjs");
  assert.ok(verify(pack).matches);
  assert.equal(replay(pack).divergence, null);
});
test("a restarted service keeps the folio, its journal and its collection", async () => {
  const fs = require("node:fs"),
    os = require("node:os"),
    path = require("node:path");
  const file = path.join(
    fs.mkdtempSync(path.join(os.tmpdir(), "palimpsest-")),
    "keep.sqlite",
  );
  const one = await serve({ DB_FILE: file });
  await one.play("kept", hearing.slice(0, 3));
  await one.stop();
  // Another collection is now configured, but the folio keeps its own.
  const two = await serve({ DB_FILE: file, COLLECTION: "ash" });
  const r = (await two.call("curator", "api/folio/kept")).body;
  assert.equal(r.version, 3);
  assert.equal(
    r.finding.total,
    (await s.call("curator", "api/folio/past?at=3")).body.finding.total,
  );
  assert.equal(
    (await two.call("curator", "api/collection?folio=kept")).body.name,
    "The Flood Depositions",
  );
  assert.equal((await two.call("curator", "api/folio/new")).body.budget, 3);
  await two.stop();
});
