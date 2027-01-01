// Persistence: one transaction per accepted command, plus the read cache.
import {
  Column,
  DataSource,
  Entity,
  Index,
  PrimaryColumn,
  PrimaryGeneratedColumn,
} from "typeorm";
import {
  BadRequestException,
  ConflictException,
  Injectable,
} from "@nestjs/common";
import { createClient } from "redis";
import { Counter, Histogram } from "prom-client";
import { hostname } from "node:os";
import {
  Command,
  State,
  decide,
  opening,
  validatePayload,
  view,
} from "./folio";
import { collection, current, known, model, register, same } from "./catalogue";
import { migrations } from "./schema";
@Entity()
export class Folio {
  @PrimaryColumn() id!: string;
  @Column("simple-json") state!: State;
  @Column({ type: "int", default: 0 }) version!: number;
}
@Entity()
@Index(["folio", "version"], { unique: true })
@Index(["folio", "key"], { unique: true })
export class Decision {
  @PrimaryGeneratedColumn() seq!: number;
  @Column() folio!: string;
  @Column() version!: number;
  @Column() actor!: string;
  @Column() key!: string;
  @Column("simple-json") command!: Command;
  @Column("simple-json") snapshot!: State;
  @Column() at!: string;
  @Column({ default: "" }) collection!: string;
  @Column({ default: "" }) model!: string;
  @Column({ default: "" }) request!: string;
  @Column({ default: "" }) node!: string;
}
@Entity()
export class Catalogue {
  @PrimaryColumn() revision!: string;
  @Column() kind!: string;
  @Column("simple-json") body!: any;
}
const url = process.env.DATABASE_URL;
const common = { entities: [Folio, Decision, Catalogue], synchronize: !url };
export const db = new DataSource(
  url
    ? {
        type: "postgres",
        url,
        ...common,
        migrations,
        poolSize: 15,
        connectTimeoutMS: 4000,
      }
    : {
        type: "sqljs",
        location: process.env.DB_FILE || "palimpsest.sqlite",
        autoSave: true,
        ...common,
      },
);
const hits = new Counter({
  name: "palimpsest_cache_reads_total",
  help: "Read paths",
  labelNames: ["result"],
});
const commits = new Counter({
  name: "palimpsest_decisions_total",
  help: "Newly accepted decisions, excluding idempotent replays",
  labelNames: ["action"],
});
const loads = new Histogram({
  name: "palimpsest_view_seconds",
  help: "Time to obtain a folio view by cache result",
  labelNames: ["result"],
  buckets: [0.001, 0.0025, 0.005, 0.01, 0.025, 0.05, 0.1, 0.5, 1],
});
const cache = process.env.REDIS_URL
  ? createClient({
      url: process.env.REDIS_URL,
      disableOfflineQueue: true,
      socket: {
        connectTimeout: 1000,
        reconnectStrategy: (n) => Math.min(250 * (n + 1), 3000),
      },
    })
  : null;
let offline = false;
cache?.on("error", () => {
  if (!offline) console.warn(JSON.stringify({ event: "cache-offline" }));
  offline = true;
});
cache?.on("ready", () => {
  offline = false;
});
const TTL = 300;
/** A cache that stalls must not stall the archive. */
const quick = <T>(p: Promise<T>) =>
  Promise.race([
    p.catch(() => null),
    new Promise<null>((r) => setTimeout(r, 150, null).unref()),
  ]);
export async function init() {
  await db.initialize();
  await db
    .createQueryBuilder()
    .insert()
    .into(Catalogue)
    .values([
      {
        revision: current.collection,
        kind: "collection",
        body: collection as any,
      },
      { revision: current.model, kind: "model", body: model as any },
    ])
    .orIgnore()
    .execute();
  if (cache) void cache.connect().catch(() => undefined);
}
export async function close() {
  if (cache?.isOpen) cache.destroy();
  if (db.isInitialized) await db.destroy();
}
async function ensure(s: State) {
  for (const rev of [s.collection, s.model])
    if (rev && !known(rev)) {
      const row = await db
        .getRepository(Catalogue)
        .findOneBy({ revision: rev });
      if (row) register(row.body);
    }
  return s;
}
export type Trace = { request?: string };
@Injectable()
export class Ledger {
  private tail: Promise<unknown> = Promise.resolve();
  async events(id: string) {
    return db
      .getRepository(Decision)
      .find({ where: { folio: id }, order: { version: "ASC" } });
  }
  private async load(id: string, cut: number, live: number): Promise<State> {
    const repo = db.getRepository(Decision);
    if (cut > 0) {
      const row = await repo.findOneBy({ folio: id, version: cut });
      if (row) return row.snapshot;
      throw new BadRequestException("Unknown version");
    }
    const first = live ? await repo.findOneBy({ folio: id, version: 1 }) : null;
    return opening(first?.snapshot);
  }
  /**
   * The database always decides the live version. Redis only holds derived
   * views of immutable versions, so a cached entry can never be stale.
   */
  async read(id: string, cut?: number) {
    const stop = loads.startTimer();
    const row = await db
      .getRepository(Folio)
      .findOne({ where: { id }, select: { id: true, version: true } });
    const live = row?.version ?? 0,
      version = cut ?? live;
    if (!Number.isInteger(version) || version < 0 || version > live)
      throw new BadRequestException("Unknown version");
    const k = live
      ? `view:${id}:${version}`
      : `view:${id}:0:${current.collection}:${current.model}`;
    const ready = cache?.isReady;
    const cached = ready ? await quick(cache!.get(k)) : null;
    if (cached) {
      hits.inc({ result: "hit" });
      stop({ result: "hit" });
      return JSON.parse(cached as string) as ReturnType<typeof view>;
    }
    const data = view(await ensure(await this.load(id, version, live)));
    if (ready) await quick(cache!.set(k, JSON.stringify(data), { EX: TTL }));
    const result = ready ? "miss" : "bypass";
    hits.inc({ result });
    stop({ result });
    return data;
  }
  async apply(id: string, c: Command, actor: string, trace: Trace = {}) {
    validatePayload(c);
    const run = () =>
      db.transaction(async (manager) => {
        // Lock order: folio advisory lock, then the folio row. The advisory
        // lock also covers folios that have no row yet.
        if (url) {
          await manager.query("SET LOCAL lock_timeout = '3s'");
          await manager.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
            id,
          ]);
        }
        const repo = manager.getRepository(Folio);
        const journal = manager.getRepository(Decision);
        const prev = await journal.findOneBy({ folio: id, key: c.key });
        if (prev) {
          if (prev.actor !== actor || !same(prev.command, c))
            throw new ConflictException("Key already used for another command");
          return { state: prev.snapshot, fresh: false };
        }
        let folio = await repo.findOne({
          where: { id },
          ...(url ? { lock: { mode: "pessimistic_write" as const } } : {}),
        });
        if (!folio) folio = repo.create({ id, state: opening() });
        await ensure(folio.state);
        folio.state = decide(folio.state, c, actor);
        folio.version = folio.state.version;
        await repo.save(folio);
        await journal.insert({
          folio: id,
          version: folio.version,
          key: c.key,
          actor,
          command: { ...c },
          snapshot: folio.state,
          at: new Date().toISOString(),
          collection: folio.state.collection || "",
          model: folio.state.model || "",
          request: trace.request || "",
          node: hostname(),
        });
        return { state: folio.state, fresh: true };
      });
    const op = url ? run() : this.tail.then(run);
    if (!url) this.tail = op.catch(() => undefined);
    const { state, fresh } = await op;
    if (fresh) commits.inc({ action: c.action });
    console.log(
      JSON.stringify({
        event: fresh ? "decision" : "decision-replayed",
        request: trace.request,
        node: hostname(),
        folio: id,
        version: state.version,
        action: c.action,
        actor,
        key: c.key,
      }),
    );
    return view(await ensure(state));
  }
}
