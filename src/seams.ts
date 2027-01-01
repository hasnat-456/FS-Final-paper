// Seam probability: one predictor shared by training, evaluation and the API.
export type Features = { ink: number; fibres: number; gap: number };
export type TreeNode =
  | { p: number; n: number }
  | { feature: number; at: number; low: TreeNode; high: TreeNode };
export type Estimator =
  | { kind: "constant"; p: number }
  | { kind: "logit"; w: number[] }
  | { kind: "tree"; root: TreeNode };
export type Model = {
  version: string;
  kind?: string;
  w: number[];
  scale?: number[];
  constant?: number;
  tree?: TreeNode;
  [extra: string]: unknown;
};
export const FLOOR = 1e-9;
export const clamp = (p: number) => Math.min(1 - FLOOR, Math.max(FLOOR, p));
/** Feature order is ink, fibres, gap. Divisors come from the model record. */
export const transform = (s: Features, scale = [100, 100, 25]) => [
  s.ink / scale[0],
  s.fibres / scale[1],
  s.gap / scale[2],
];
export function estimate(e: Estimator, s: Features, scale?: number[]) {
  const x = transform(s, scale);
  if (e.kind === "constant") return e.p;
  if (e.kind === "logit") {
    const z = x.reduce((n, v, i) => n + v * e.w[i + 1], e.w[0]);
    return 1 / (1 + Math.exp(-z));
  }
  let node = e.root;
  while ("low" in node)
    node = x[node.feature] <= node.at ? node.low : node.high;
  return node.p;
}
export function estimator(model: Model, kind = model.kind || "logit") {
  if (kind === "constant" && model.constant !== undefined)
    return { kind: "constant", p: model.constant } as Estimator;
  if (kind === "tree" && model.tree)
    return { kind: "tree", root: model.tree } as Estimator;
  if (kind === "logit") return { kind: "logit", w: model.w } as Estimator;
  throw Error("Model record has no " + kind + " parameters");
}
