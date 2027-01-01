// Controlled schema step: runs once before the replicas start.
import "reflect-metadata";
import { db } from "./store";
async function run() {
  await db.initialize();
  const done = await db.runMigrations({ transaction: "each" });
  console.log(JSON.stringify({ applied: done.map((m) => m.name), ok: true }));
  await db.destroy();
}
run().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
