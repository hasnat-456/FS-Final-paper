// Exhaustive joint reconstruction, ranking, findings and minimum explanations.
import {
  Card,
  Collection,
  Fact,
  Strip,
  collection,
  current,
  lookup,
  model,
} from "./catalogue";
import { Features, Model, clamp, estimate, estimator } from "./seams";
export { collection, model };
export type Reading = { test: string; answer: string; revision: number };
export type Position = {
  budget: number;
  readings: Reading[];
  pending?: string;
  collection?: string;
  model?: string;
};
export type Tile = Strip & { reverse: boolean; left: string; right: string };
type Rows = Tile[][];
const LIMIT = 250_000;
export const ascii = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
export function holds(rows: Rows, rule: Fact) {
  const row = (id: string) => rows.findIndex((r) => r.some((t) => t.id === id));
  const col = (id: string) => rows[row(id)].findIndex((t) => t.id === id);
  switch (rule.kind) {
    case "upper":
      return row(rule.a) === 0;
    case "same":
      return row(rule.a) === row(rule.b);
    case "turned":
      return rows[row(rule.a)][col(rule.a)].reverse;
    case "before":
      return row(rule.a) === row(rule.b) && col(rule.a) < col(rule.b);
    default:
      throw Error("Unknown claim " + rule.kind);
  }
}
const exterior = (m: string) => m === "^" || m === "$";
/** Internal seam rule: exterior markers never join, ? joins any other mark. */
export const join = (left: string, right: string) =>
  !exterior(left) &&
  !exterior(right) &&
  (left === "?" || right === "?" || left === right);
export const features = (a: Strip, b: Strip): Features => ({
  ink: 100 - Math.abs(a.ink - b.ink),
  fibres: 100 - Math.abs(a.fibres - b.fibres),
  gap: Math.abs(a.level - b.level),
});
export const probability = (s: Features, m: Model = model, kind?: string) =>
  estimate(estimator(m, kind), s, m.scale);
export const say = (r: Fact) =>
  r.kind === "upper"
    ? r.a + " belongs to Dawn"
    : r.kind === "turned"
      ? r.a + " is reversed"
      : r.kind === "same"
        ? r.a + " and " + r.b + " share a row"
        : r.a + " is left of " + r.b + " in one row";
const place = (s: Strip, reverse: boolean): Tile => ({
  ...s,
  reverse,
  left: s.marks[reverse ? 1 : 0],
  right: s.marks[reverse ? 0 : 1],
});
/** Sorting before summing makes equal seam multisets give bit-equal scores. */
const logSum = (ps: number[]) =>
  ps
    .map((p) => Math.log(clamp(p)))
    .sort((a, b) => a - b)
    .reduce((n, v) => n + v, 0);
export type World = ReturnType<Engine["describe"]>;
type Tally = { size: number; tested: number; successful: number };
const has = (row: string[], id: string) =>
  row.some((t) => t.slice(0, -1) === id);
export class Engine {
  readonly worlds: World[];
  private readonly memo = new Map<string, ReturnType<Engine["study"]>>();
  constructor(
    readonly c: Collection,
    readonly m: Model,
    readonly revisions = { collection: "", model: "" },
  ) {
    this.worlds = this.enumerate();
    // Each row has one subject (Q or W) and one qualifying word (N or I).
    for (const [a, b] of [
      ["Q", "W"],
      ["N", "I"],
    ])
      if (
        this.worlds.some((w) =>
          w.names.some((row) => has(row, a) && has(row, b)),
        )
      )
        throw Error(`Invalid collection: ${a} and ${b} can share a row`);
  }
  disputes(rows: Rows) {
    const boxes = new Map<string, (Card & { text: string })[]>();
    for (const card of this.c.cards)
      if (holds(rows, card) !== card.yes)
        boxes.set(card.box, [
          ...(boxes.get(card.box) || []),
          {
            ...card,
            text: say(card) + ": card says " + (card.yes ? "yes" : "no"),
          },
        ]);
    return [...boxes].map(([box, cards]) => ({ box, cards }));
  }
  describe(rows: Rows) {
    const disputes = this.disputes(rows);
    const seams = rows.flatMap((row) =>
      row.slice(1).map((b, i) => {
        const x = features(row[i], b);
        return { from: row[i].id, to: b.id, ...x, p: probability(x, this.m) };
      }),
    );
    const names = rows.map((row) =>
      row.map((t) => t.id + (t.reverse ? "-" : "+")),
    );
    const level = this.m.constant ?? 0.5;
    return {
      key: names.map((row) => row.join(".")).join("/"),
      names,
      denied: holds(rows, { kind: "same", a: "Q", b: "N" }),
      rejected: disputes.map((d) => d.box),
      disputes,
      score: logSum(seams.map((s) => s.p)),
      flat: logSum(seams.map(() => level)),
      seams,
      lines: rows.map((r) => r.map((t) => t.words).join(" ")),
      answers: Object.fromEntries(
        this.c.tests.map((t) => [t.id, holds(rows, t) ? "yes" : "no"]),
      ) as Record<string, string>,
    };
  }
  private enumerate() {
    const out: World[] = [];
    const { length: size, fragments, allowance } = this.c;
    const used = new Set<string>(),
      rows: Rows = [[], []];
    const visit = (n: number) => {
      if (n === 2 * size) {
        if (this.disputes(rows).length <= allowance)
          out.push(this.describe(rows));
        if (out.length > LIMIT)
          throw Error("Collection admits more than " + LIMIT + " arrangements");
        return;
      }
      const col = n % size,
        r = Math.floor(n / size),
        line = rows[r];
      for (const s of fragments) {
        if (
          used.has(s.id) ||
          !s.slots.includes(col) ||
          (col === 0) !== (s.id === "A" || s.id === "B") ||
          (col === 0 && s.id !== (r === 0 ? "A" : "B"))
        )
          continue;
        for (const reverse of s.turn ? [false, true] : [false]) {
          const t = place(s, reverse);
          if (col ? !join(line[col - 1].right, t.left) : t.left !== "^")
            continue;
          if (col === size - 1 && t.right !== "$") continue;
          line.push(t);
          used.add(s.id);
          visit(n + 1);
          used.delete(s.id);
          line.pop();
        }
      }
    };
    visit(0);
    return out.sort((a, b) => b.score - a.score || ascii(a.key, b.key));
  }
  survivors(readings: Pick<Reading, "test" | "answer">[]) {
    return this.worlds.filter((w) =>
      readings.every(
        (r) => r.answer === "blank" || w.answers[r.test] === r.answer,
      ),
    );
  }
  inspect(key: string, readings: Reading[]) {
    return this.survivors(readings).find((w) => w.key === key) ?? null;
  }
  /** Explains every rule a proposed physical arrangement breaks. */
  examine(key: string, readings: Reading[]) {
    const reasons: string[] = [];
    const parts = key.split("/").map((r) => (r ? r.split(".") : []));
    if (parts.length !== 2)
      return { admitted: false, reasons: ["Write Dawn/Dusk with one slash"] };
    const byId = new Map(this.c.fragments.map((f) => [f.id, f]));
    const seen = new Set<string>();
    const rows: Rows = parts.map((row, r) => {
      const label = r ? "Dusk" : "Dawn";
      if (row.length !== this.c.length)
        reasons.push(`${label} holds ${row.length} of ${this.c.length} strips`);
      return row.flatMap((code, col) => {
        const s = byId.get(code.slice(0, -1)),
          sign = code.slice(-1);
        if (!s || !"+-".includes(sign)) {
          reasons.push(`${label} ${col}: unknown strip "${code}"`);
          return [];
        }
        if (seen.has(s.id)) reasons.push(`${s.id} is used more than once`);
        seen.add(s.id);
        if (!s.slots.includes(col))
          reasons.push(`${s.id} is not permitted in column ${col}`);
        if (sign === "-" && !s.turn) reasons.push(`${s.id} cannot be reversed`);
        if (col === 0 && s.id !== (r ? "B" : "A"))
          reasons.push(`${label} must begin with ${r ? "B" : "A"}`);
        return [place(s, sign === "-")];
      });
    });
    for (const s of this.c.fragments)
      if (!seen.has(s.id)) reasons.push(`${s.id} is not placed`);
    rows.forEach((row, r) => {
      const label = r ? "Dusk" : "Dawn";
      row.slice(1).forEach((b, i) => {
        if (!join(row[i].right, b.left))
          reasons.push(
            `${label} seam ${row[i].id}|${b.id}: ${row[i].right} does not meet ${b.left}`,
          );
      });
      if (row.length && row[0].left !== "^")
        reasons.push(`${label} left margin needs ^`);
      if (row.length && row[row.length - 1].right !== "$")
        reasons.push(`${label} right margin needs $`);
    });
    if (reasons.length) return { admitted: false, reasons };
    const world = this.describe(rows);
    if (world.disputes.length > this.c.allowance)
      reasons.push(
        `Disputed boxes ${world.rejected.join(", ")} exceed the allowance of ${this.c.allowance}`,
      );
    for (const r of readings)
      if (r.answer !== "blank" && world.answers[r.test] !== r.answer)
        reasons.push(
          `Inspection ${r.test} was read ${r.answer}, this arrangement needs ${world.answers[r.test]}`,
        );
    return { admitted: !reasons.length, reasons, world };
  }
  analyse(readings: Reading[]) {
    const k = readings.map((r) => r.test + r.answer + r.revision).join();
    let v = this.memo.get(k);
    if (!v) {
      if (this.memo.size > 500) this.memo.clear();
      this.memo.set(k, (v = this.study(readings)));
    }
    return v;
  }
  private study(readings: Reading[]) {
    const pool = this.survivors(readings);
    const { negative, positive, pairs } = counts(pool);
    const weigh = (score: (w: World) => number) => {
      if (!pool.length) return { weights: [], denial: null };
      const top = pool.reduce((m, w) => Math.max(m, score(w)), -Infinity);
      const raw = pool.map((w) => Math.exp(score(w) - top));
      const mass = raw.reduce((a, b) => a + b, 0);
      const weights = raw.map((x) => x / mass);
      const denial = weights.reduce(
        (n, x, i) => n + (pool[i].denied ? x : 0),
        0,
      );
      return { weights, denial };
    };
    const main = weigh((w) => w.score),
      flat = weigh((w) => w.flat);
    const brief = ({ key, score, denied, lines, rejected }: World) => ({
      key,
      score,
      denied,
      lines,
      rejected,
    });
    const denial = pool.find((w) => w.denied),
      affirmation = pool.find((w) => !w.denied);
    return {
      verdict: verdict(pool),
      negative,
      positive,
      pairs,
      total: pool.length,
      transcriptions: new Set(pool.map((w) => w.lines.join("\n"))).size,
      confidence: main.denial,
      candidates: pool
        .slice(0, 12)
        .map((w, i) => ({ ...brief(w), weight: main.weights[i] })),
      contrast: pool.find((w) => w.denied !== pool[0].denied)?.key,
      strongest: {
        denial: denial ? brief(denial) : null,
        affirmation: affirmation ? brief(affirmation) : null,
      },
      comparison:
        denial && affirmation
          ? this.compare(denial, affirmation, readings)
          : null,
      constant: {
        probability: this.m.constant ?? 0.5,
        confidence: flat.denial,
        candidates: [...pool]
          .sort((a, b) => b.flat - a.flat || ascii(a.key, b.key))
          .slice(0, 5)
          .map((w) => ({ key: w.key, score: w.flat, denied: w.denied })),
      },
      revisions: this.revisions,
    };
  }
  private compare(d: World, a: World, readings: Reading[]) {
    const positions = d.names.flatMap((row, r) =>
      row.flatMap((code, col) =>
        code === a.names[r][col]
          ? []
          : [{ row: r, col, denial: code, affirmation: a.names[r][col] }],
      ),
    );
    const moved = new Set(
      positions.flatMap((p) => [
        p.denial.slice(0, -1),
        p.affirmation.slice(0, -1),
      ]),
    );
    const width = this.c.length - 1;
    return {
      positions,
      seams: d.seams
        .map((s, i) => ({
          row: Math.floor(i / width),
          col: i % width,
          denial: s.from + "|" + s.to,
          affirmation: a.seams[i].from + "|" + a.seams[i].to,
          difference: Math.log(clamp(s.p)) - Math.log(clamp(a.seams[i].p)),
        }))
        .sort((x, y) => Math.abs(y.difference) - Math.abs(x.difference)),
      cards: this.c.cards
        .filter((c) => moved.has(c.a) || moved.has(c.b))
        .map((c) => ({
          box: c.box,
          text: say(c),
          recorded: c.yes ? "yes" : "no",
          denial: d.rejected.includes(c.box) ? "box disputed" : "box agrees",
          affirmation: a.rejected.includes(c.box)
            ? "box disputed"
            : "box agrees",
        })),
      inspections: readings
        .filter((r) => {
          const t = this.c.tests.find((t) => t.id === r.test)!;
          return moved.has(t.a) || moved.has(t.b);
        })
        .map((r) => ({
          test: r.test,
          text: say(this.c.tests.find((t) => t.id === r.test)!),
          answer: r.answer,
        })),
    };
  }
  /** Breadth-first by size, lexicographic within a size. */
  private smallest(ids: string[], ok: (set: string[]) => boolean) {
    const search: Tally[] = [];
    for (let size = 0; size <= ids.length; size++) {
      const row: Tally = { size, tested: 0, successful: 0 };
      let found: string[] | null = null;
      const walk = (from: number, set: string[]) => {
        if (set.length === size) {
          row.tested++;
          if (ok(set)) {
            row.successful++;
            found ??= [...set];
          }
          return;
        }
        for (let i = from; i < ids.length; i++) walk(i + 1, [...set, ids[i]]);
      };
      walk(0, []);
      search.push(row);
      if (found) return { set: found as string[], search };
    }
    return { set: null, search };
  }
  explain(readings: Reading[]) {
    const active = readings.filter((r) => r.answer !== "blank");
    const ids = active.map((r) => r.test).sort(ascii);
    const pick = (set: string[]) => active.filter((r) => set.includes(r.test));
    const finding = verdict(this.survivors(active));
    const base = { finding, active: ids, opening: counts(this.worlds) };
    if (finding === "Disputed")
      return {
        ...base,
        note: "Both readings survive, so the two opposing arrangements are the explanation.",
      };
    if (finding === "Conflict") {
      const core = this.smallest(ids, (s) => !this.survivors(pick(s)).length);
      const withdrawal = this.smallest(
        ids,
        (s) =>
          this.survivors(active.filter((r) => !s.includes(r.test))).length > 0,
      );
      return {
        ...base,
        core,
        withdrawal,
        note: withdrawal.set
          ? "The core shows which readings cannot all be true. The withdrawal shows the fewest readings that would have to be wrong."
          : "The opening evidence is inconsistent by itself. No withdrawal of modern readings can repair it.",
      };
    }
    const minimum = this.smallest(
      ids,
      (s) => verdict(this.survivors(pick(s))) === finding,
    );
    const key = pick(minimum.set!);
    const supporting = this.survivors(active)[0];
    return {
      ...base,
      minimum,
      supporting: supporting.key,
      // Certificate: every opposite arrangement with a reading that excludes it.
      eliminated: this.worlds
        .filter((w) => w.denied !== supporting.denied)
        .map((w) => ({
          key: w.key,
          by: key.find((r) => w.answers[r.test] !== r.answer)!.test,
        })),
      note: minimum.set!.length
        ? "Every opposite arrangement allowed by the fixed rules is excluded by a listed reading."
        : "The physical rules and legacy cards force this finding without modern readings.",
    };
  }
  /** Patches are consumed on authorisation, whatever the answer. */
  patches(s: Position) {
    const spent = new Set([...s.readings.map((r) => r.test), s.pending]);
    const used = new Set(
      this.c.tests.filter((t) => spent.has(t.id)).flatMap((t) => t.patches),
    );
    const all = [...new Set(this.c.tests.flatMap((t) => t.patches))].sort(
      ascii,
    );
    return {
      used: all.filter((p) => used.has(p)),
      free: all.filter((p) => !used.has(p)),
    };
  }
  remaining(s: Position) {
    const used = this.patches(s).used;
    return this.c.tests.filter(
      (t) =>
        t.cost <= s.budget &&
        t.id !== s.pending &&
        !s.readings.some((r) => r.test === t.id) &&
        !t.patches.some((p) => used.includes(p)),
    );
  }
}
export function counts(pool: { denied: boolean }[]) {
  const negative = pool.filter((w) => w.denied).length,
    positive = pool.length - negative;
  return { negative, positive, pairs: negative * positive };
}
export function verdict(pool: { denied: boolean }[]) {
  const { negative, positive } = counts(pool);
  return !pool.length
    ? "Conflict"
    : !negative
      ? "Affirmed"
      : !positive
        ? "Denied"
        : "Disputed";
}
const engines = new Map<string, Engine>();
/** Folios stay bound to the collection and model in force when they opened. */
export function engineFor(s: { collection?: string; model?: string } = {}) {
  const c = s.collection || current.collection,
    m = s.model || current.model,
    k = c + "/" + m;
  let e = engines.get(k);
  if (!e) {
    e = new Engine(lookup<Collection>(c), lookup<Model>(m), {
      collection: c,
      model: m,
    });
    if (engines.size > 20) engines.clear();
    engines.set(k, e);
  }
  return e;
}
/** A temporary research question. Nothing is stored. */
export const withAllowance = (e: Engine, allowance: number) =>
  new Engine({ ...e.c, allowance }, e.m, e.revisions);
// Inherited function interfaces, bound to the configured collection.
export const analyse = (r: Reading[]) => engineFor().analyse(r);
export const inspect = (k: string, r: Reading[]) => engineFor().inspect(k, r);
export const remaining = (s: Position) => engineFor(s).remaining(s);
export { recommend } from "./planning";
