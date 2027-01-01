const { field, login, request } = require("./rehearsal.cjs");
const fs = require("node:fs");
const name = process.argv[3] || "hearing-" + Date.now();
if (!/^[a-z0-9-]{1,40}$/.test(name)) throw Error("Invalid folio name");
field(
  JSON.parse(fs.readFileSync(process.argv[2] || "data/hearing.json")),
  name,
).then(async (events) => {
  fs.mkdirSync("exports", { recursive: true });
  fs.writeFileSync(
    "exports/" + name + ".json",
    JSON.stringify(events, null, 2),
  );
  const pack = await request(
    "api/folio/" + name + "/package",
    await login("historian"),
  );
  fs.writeFileSync(
    "exports/" + name + ".package.json",
    JSON.stringify(pack, null, 2),
  );
});
