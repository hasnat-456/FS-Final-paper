// Collections and model records: validation, content revisions and lookup.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { Model } from "./seams";
export type Strip = {
  id: string;
  words: string;
  slots: number[];
  marks: string;
  ink: number;
  fibres: number;
  level: number;
  turn: boolean;
};
export type Fact = { kind: string; a: string; b: string };
export type Card = Fact & { box: string; yes: boolean };
export type Probe = Fact & { id: string; cost: number; patches: string[] };
export type Collection = {
  name: string;
  length: number;
  budget: number;
  allowance: number;
  fragments: Strip[];
  cards: Card[];
  tests: Probe[];
};
const canonical = (v: unknown): string =>
  Array.isArray(v)
    ? "[" + v.map(canonical).join(",") + "]"
    : v && typeof v === "object"
      ? "{" +
        Object.entries(v)
          .filter(([, x]) => x !== undefined)
          .sort(([a], [b]) => (a < b ? -1 : 1))
          .map(([k, x]) => JSON.stringify(k) + ":" + canonical(x))
          .join(",") +
        "}"
      : JSON.stringify(v);
export const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);
/** A revision is the first 12 hex digits of the SHA-256 of canonical JSON. */
export const revision = (v: unknown) =>
  createHash("sha256").update(canonical(v)).digest("hex").slice(0, 12);
export function validateCollection(c: Collection): Collection {
  const need = (ok: unknown, why: string) => {
    if (!ok) throw Error("Invalid collection: " + why);
  };
  const int = (n: unknown, lo: number, hi: number) =>
    Number.isInteger(n) && (n as number) >= lo && (n as number) <= hi;
  const num = (n: unknown, lo: number, hi: number) =>
    typeof n === "number" && n >= lo && n <= hi;
  const text = (v: unknown) => typeof v === "string" && v.length > 0;
  need(c && typeof c === "object" && text(c.name), "name");
  need(int(c.length, 4, 7), "length must be 4 to 7");
  need(int(c.budget, 0, 6), "budget must be 0 to 6");
  need(int(c.allowance, 0, 12), "allowance");
  need(
    Array.isArray(c.fragments) && c.fragments.length === 2 * c.length,
    "fragments must fill both rows exactly",
  );
  need(Array.isArray(c.cards) && c.cards.length <= 12, "at most 12 cards");
  need(Array.isArray(c.tests) && c.tests.length <= 10, "at most 10 tests");
  const ids = new Set(c.fragments.map((f) => f.id));
  need(ids.size === c.fragments.length, "duplicate fragment identifier");
  for (const id of ["A", "B", "Q", "W", "N"])
    need(ids.has(id), "missing " + id);
  for (const f of c.fragments) {
    need(text(f.id) && /^[A-Za-z0-9_]+$/.test(f.id), "fragment identifier");
    need(text(f.words), f.id + " words");
    need(typeof f.marks === "string" && f.marks.length === 2, f.id + " marks");
    need(typeof f.turn === "boolean", f.id + " turn");
    need(num(f.ink, 0, 100) && num(f.fibres, 0, 100), f.id + " readings");
    need(num(f.level, 0, 25), f.id + " level");
    need(
      Array.isArray(f.slots) &&
        f.slots.length &&
        f.slots.every((s) => int(s, 0, c.length - 1)),
      f.id + " slots",
    );
  }
  const fact = (r: Fact, label: string) => {
    need(["upper", "same", "turned", "before"].includes(r.kind), label);
    need(ids.has(r.a), label + " fragment a");
    if (r.kind === "same" || r.kind === "before")
      need(ids.has(r.b), label + " fragment b");
  };
  c.cards.forEach((r, i) => {
    fact(r, "card " + (i + 1));
    need(text(r.box) && typeof r.yes === "boolean", "card " + (i + 1));
  });
  need(
    new Set(c.tests.map((t) => t.id)).size === c.tests.length,
    "duplicate inspection identifier",
  );
  for (const t of c.tests) {
    need(text(t.id), "inspection identifier");
    fact(t, t.id);
    need(Number.isInteger(t.cost) && t.cost > 0, t.id + " cost");
    need(
      Array.isArray(t.patches) && t.patches.length && t.patches.every(text),
      t.id + " patches",
    );
  }
  return c;
}
const read = (file: string) => JSON.parse(readFileSync(file, "utf8"));
const name = process.env.COLLECTION || "flood";
if (!/^[A-Za-z0-9_-]+$/.test(name)) throw Error("Invalid COLLECTION name");
export const collection = validateCollection(read("data/" + name + ".json"));
export const model: Model = read("data/model.json");
const shelf = new Map<string, Collection | Model>();
export function register(body: Collection | Model) {
  const rev = revision(body);
  shelf.set(rev, body);
  return rev;
}
export const current = {
  collection: register(collection),
  model: register(model),
};
export const known = (rev: string) => shelf.has(rev);
/** Registered bodies first, then any JSON file in data with that revision. */
export function lookup<T extends Collection | Model>(rev: string): T {
  if (!shelf.has(rev))
    for (const f of readdirSync("data").filter((f) => f.endsWith(".json"))) {
      if (f === "archive.json") continue;
      const body = read("data/" + f);
      if (revision(body) === rev) shelf.set(rev, body);
    }
  const body = shelf.get(rev);
  if (!body) throw Error("Unknown catalogue revision " + rev);
  return body as T;
}
