// Small synthetic folios from a recorded seed.
function synthetic(seed) {
  let state = seed * 7919 + 17;
  const rand = (n) => {
    state = (state * 48271) % 2147483647;
    return state % n;
  };
  const pick = (list) => list[rand(list.length)];
  const length = 4 + rand(2);
  const strip = (id, words, slots, marks, turn = false) => ({
    id,
    words,
    slots,
    marks,
    turn,
    ink: rand(101),
    fibres: rand(101),
    level: rand(26),
  });
  const fragments = [
    strip("A", "At dawn,", [0], "^a"),
    strip("B", "At dusk,", [0], "^b"),
    strip("Q", "the queen", [1], "?x"),
    strip("W", "the warden", [1], "?x"),
    strip("N", "did not", [2], pick(["xz", "x?"]), rand(2) === 1),
    strip("I", "did indeed", [2], pick(["xz", "?z"])),
  ];
  for (let k = 3; k < length - 1; k++)
    fragments.push(
      strip("C" + k, "order", [k], "??", true),
      strip("D" + k, "order", [k], "z?", rand(2) === 1),
    );
  fragments.push(
    strip("G", "the gates opened.", [length - 1], "?$"),
    strip("H", "the gates opened.", [length - 1], "?$"),
  );
  const ids = fragments.map((f) => f.id).filter((i) => i !== "A" && i !== "B");
  const claim = () => {
    const kind = pick(["same", "same", "upper", "turned", "before"]);
    const a = pick(ids);
    const b = pick(ids.filter((i) => i !== a));
    return { kind, a, b: kind === "same" || kind === "before" ? b : "" };
  };
  return {
    name: "Synthetic " + seed,
    length,
    budget: 2 + rand(3),
    allowance: 1,
    fragments,
    cards: ["Elm", "Fir"].map((box) => ({
      box,
      yes: rand(2) === 1,
      ...claim(),
    })),
    tests: Array.from({ length: 5 }, (_, i) => ({
      id: "S" + (i + 1),
      cost: 1 + rand(2),
      patches: [
        ...new Set([pick(["p", "q", "r", "s"]), pick(["p", "t", "u", "v"])]),
      ],
      ...claim(),
    })),
  };
}
module.exports = { synthetic };
