import React from "react";
import { useResource, useDesk } from "./hooks.js";
export const pct = (n) => (n == null ? "—" : (100 * n).toFixed(1) + "%");
export const num = (n) => (Number.isInteger(n) ? n : n.toFixed(4));
export const ROWS = ["Dawn", "Dusk"];
export const fact = (r) =>
  r.kind === "upper"
    ? r.a + " belongs to Dawn"
    : r.kind === "turned"
      ? r.a + " is reversed"
      : r.kind === "same"
        ? `${r.a} and ${r.b} share a row`
        : `${r.a} is left of ${r.b} in one row`;
export const edges = (f, sign) =>
  sign === "-" ? [f.marks[1], f.marks[0]] : [f.marks[0], f.marks[1]];
export function Wait({ of: r, children }) {
  if (r.loading)
    return (
      <p role="status">
        <span className="spinner-border spinner-border-sm" aria-hidden="true" />{" "}
        Reading the archive…
      </p>
    );
  if (r.error)
    return (
      <p className="alert alert-danger" role="alert">
        {r.error.message}
      </p>
    );
  return r.data ? children(r.data) : null;
}
const MARK = { Affirmed: "✓", Denied: "✕", Disputed: "⇄", Conflict: "!" };
export function Finding({ f }) {
  const cells = [
    ["Finding", `${MARK[f.verdict]} ${f.verdict}`],
    ["Physical arrangements", f.total],
    ["Distinct transcriptions", f.transcriptions],
    ["Denials / affirmations", `${f.negative} / ${f.positive}`],
    ["Opposing pairs", f.pairs],
    ["Model weight for denial", pct(f.confidence)],
  ];
  return (
    <dl className="metrics" aria-label="Finding">
      {cells.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}
/** One arrangement as strips. `against` marks the positions that differ. */
export function Strips({ names, against }) {
  const { c } = useDesk();
  return names.map((row, r) => (
    <div key={r} className="depo">
      <span className="rowname">{ROWS[r]}</span>
      <ol className="strips">
        {row.map((code, col) => {
          const f = c.fragments.find((f) => f.id === code.slice(0, -1));
          const [l, e] = edges(f, code.slice(-1));
          const moved = against && against[r][col] !== code;
          return (
            <li key={col} className={"strip" + (moved ? " moved" : "")}>
              <small>
                {code} {moved && <b>moved</b>}
              </small>
              <span>{f.words}</span>
              <small className="edges" aria-label={`edges ${l} and ${e}`}>
                {l} · {e}
              </small>
            </li>
          );
        })}
      </ol>
    </div>
  ));
}
export function Witness({ code, against, title }) {
  const { path, suffix } = useDesk();
  const r = useWitness(path, suffix, code);
  return (
    <article className="paper">
      <h3>{title}</h3>
      <Wait of={r}>
        {(w) => (
          <>
            {!w.admitted && (
              <p className="alert alert-warning">
                Not admitted at this version: {w.reasons.join("; ")}
              </p>
            )}
            {w.world && (
              <>
                <p>
                  <b>{w.world.denied ? "Denial" : "Affirmation"}</b> · log score{" "}
                  {w.world.score.toFixed(4)}
                </p>
                <Strips
                  names={w.world.names}
                  against={against?.split("/").map((x) => x.split("."))}
                />
                <p className="reading">
                  {w.world.lines.map((l, i) => (
                    <span key={i}>
                      <b>{ROWS[i]}:</b> {l}{" "}
                    </span>
                  ))}
                </p>
                <p>
                  <b>Text key:</b> <code>{w.world.key}</code>
                </p>
                <h4>Disagreeing cards</h4>
                {w.world.disputes.length ? (
                  <ul>
                    {w.world.disputes.map((d) => (
                      <li key={d.box}>
                        <b>{d.box} box</b>
                        <ul>
                          {d.cards.map((k, i) => (
                            <li key={i}>{k.text}</li>
                          ))}
                        </ul>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>Every card agrees.</p>
                )}
                <details>
                  <summary>Seam record</summary>
                  <div className="table-responsive">
                    <table className="table table-sm">
                      <thead>
                        <tr>
                          <th>Seam</th>
                          <th>Ink</th>
                          <th>Fibres</th>
                          <th>Gap</th>
                          <th>Join probability</th>
                        </tr>
                      </thead>
                      <tbody>
                        {w.world.seams.map((e) => (
                          <tr key={e.from}>
                            <td>
                              {e.from} → {e.to}
                            </td>
                            <td>{e.ink}</td>
                            <td>{e.fibres}</td>
                            <td>{e.gap}</td>
                            <td>{pct(e.p)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              </>
            )}
          </>
        )}
      </Wait>
    </article>
  );
}
import { useEffect, useState } from "react";
import { api } from "./api.js";
export function useWitness(path, suffix, key) {
  const [state, set] = useState({});
  useEffect(() => {
    let on = true;
    set({ loading: !!key });
    if (key)
      api(path + "/examine" + suffix, { key })
        .then((data) => on && set({ data }))
        .catch((error) => on && set({ error }));
    return () => {
      on = false;
    };
  }, [path, suffix, key]);
  return state;
}
export { useResource };
