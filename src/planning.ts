// Exact inspection policy: worst pairs, expected pairs, expected cost, then id.
import { Engine, Position, World, ascii, engineFor } from "./evidence";
import { Probe } from "./catalogue";
export const TOLERANCE = 1e-9;
export const BLANK = 0.2;
export type Value = { worst: number; expected: number; cost: number };
type Situation = {
  pool: World[];
  tests: Probe[];
  budget: number;
  blank: boolean;
};
type Child = { answer: string; probability: number; next: Situation };
export type Branch = {
  answer: string;
  probability: number;
  size: number;
  budget: number;
  pairs: number;
  value: Value;
  decision: string;
  available: string[];
  policy?: Choice[];
};
export type Choice = Value & { id: string; mean: number; branches: Branch[] };
/** Negative when a is better. STOP sorts before every identifier. */
export function better(
  a: Value & { id: string },
  b: Value & { id: string },
): number {
  if (a.worst !== b.worst) return a.worst - b.worst;
  if (Math.abs(a.expected - b.expected) > TOLERANCE)
    return a.expected - b.expected;
  if (Math.abs(a.cost - b.cost) > TOLERANCE) return a.cost - b.cost;
  if (a.id === b.id) return 0;
  return a.id === "STOP" ? -1 : b.id === "STOP" ? 1 : ascii(a.id, b.id);
}
const pairsOf = (pool: World[]) => {
  const d = pool.filter((w) => w.denied).length;
  return d * (pool.length - d);
};
export class Planner {
  private readonly cache = new Map<string, Value & { id: string }>();
  private readonly index: Map<World, number>;
  constructor(readonly engine: Engine) {
    this.index = new Map(engine.worlds.map((w, i) => [w, i]));
  }
  get states() {
    return this.cache.size;
  }
  start(s: Position): Situation {
    return {
      pool: this.engine.survivors(s.readings),
      tests: this.engine.remaining(s),
      budget: s.budget,
      blank: !s.readings.some((r) => r.answer === "blank"),
    };
  }
  children(s: Situation, t: Probe): Child[] {
    const budget = s.budget - t.cost;
    const tests = s.tests.filter(
      (u) =>
        u !== t &&
        u.cost <= budget &&
        !u.patches.some((p) => t.patches.includes(p)),
    );
    const share = s.blank ? 1 - BLANK : 1;
    const out: Child[] = [];
    for (const answer of ["yes", "no"]) {
      const pool = s.pool.filter((w) => w.answers[t.id] === answer);
      if (pool.length)
        out.push({
          answer,
          probability: (share * pool.length) / s.pool.length,
          next: { pool, tests, budget, blank: s.blank },
        });
    }
    if (s.blank)
      out.push({
        answer: "blank",
        probability: BLANK,
        next: { pool: s.pool, tests, budget, blank: false },
      });
    return out;
  }
  private combine(t: Probe, parts: { probability: number; value: Value }[]) {
    return {
      id: t.id,
      worst: Math.max(...parts.map((p) => p.value.worst)),
      expected: parts.reduce((n, p) => n + p.probability * p.value.expected, 0),
      cost:
        t.cost + parts.reduce((n, p) => n + p.probability * p.value.cost, 0),
    };
  }
  /** The exact surviving set is part of the key, never only its size. */
  solve(s: Situation): Value & { id: string } {
    const key = [
      s.pool.map((w) => this.index.get(w)).join(","),
      s.tests.map((t) => t.id).join(","),
      s.budget,
      s.blank,
    ].join("|");
    const old = this.cache.get(key);
    if (old) return old;
    const pairs = pairsOf(s.pool);
    let best = { id: "STOP", worst: pairs, expected: pairs, cost: 0 };
    if (pairs)
      for (const t of s.tests) {
        const v = this.combine(
          t,
          this.children(s, t).map((c) => ({
            probability: c.probability,
            value: this.solve(c.next),
          })),
        );
        if (better(v, best) < 0) best = v;
      }
    this.cache.set(key, best);
    return best;
  }
  choices(s: Situation, depth: number): Choice[] {
    const pairs = pairsOf(s.pool);
    const out: Choice[] = [
      {
        id: "STOP",
        worst: pairs,
        expected: pairs,
        mean: pairs,
        cost: 0,
        branches: [],
      },
    ];
    if (pairs)
      for (const t of s.tests) {
        const branches = this.children(s, t).map((c): Branch => {
          const { id, ...value } = this.solve(c.next);
          return {
            answer: c.answer,
            probability: c.probability,
            size: c.next.pool.length,
            budget: c.next.budget,
            pairs: pairsOf(c.next.pool),
            value,
            decision: id,
            available: c.next.tests.map((u) => u.id),
            ...(depth > 0 ? { policy: this.choices(c.next, depth - 1) } : {}),
          };
        });
        const v = this.combine(t, branches);
        out.push({ ...v, mean: v.expected, branches });
      }
    return out.sort(better);
  }
  /** Same outcome model, but always buys the cheapest legal inspection. */
  cheapest(s: Situation): Value & { id: string } {
    const pairs = pairsOf(s.pool);
    const t = [...s.tests].sort(
      (a, b) => a.cost - b.cost || ascii(a.id, b.id),
    )[0];
    if (!pairs || !t)
      return { id: "STOP", worst: pairs, expected: pairs, cost: 0 };
    return this.combine(
      t,
      this.children(s, t).map((c) => ({
        probability: c.probability,
        value: this.cheapest(c.next),
      })),
    );
  }
}
export function recommend(s: Position, depth = 1) {
  const engine = engineFor(s);
  const planner = new Planner(engine);
  const began = performance.now();
  const start = planner.start(s);
  const conflict = !start.pool.length;
  const choices = conflict ? [] : planner.choices(start, depth);
  return {
    choices,
    preferred: choices[0]?.id ?? null,
    suspended: conflict
      ? "Conflict suspends planning until the evidence is reviewed."
      : s.pending
        ? "Inspection " + s.pending + " is awaiting its answer."
        : null,
    cheapest: conflict ? null : planner.cheapest(start),
    blankAvailable: start.blank,
    budget: s.budget,
    states: planner.states,
    milliseconds: performance.now() - began,
  };
}
