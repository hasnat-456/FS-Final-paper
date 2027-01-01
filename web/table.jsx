import React, { useEffect, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { api } from "./api.js";
import { useDesk } from "./hooks.js";
import { choose, hold, lay, lift, pin, place, reverse } from "./state.js";
import { Finding, ROWS, Witness, edges, fact, pct } from "./parts.jsx";
const exterior = (m) => m === "^" || m === "$";
const meets = (a, b) =>
  !exterior(a) && !exterior(b) && (a === "?" || b === "?" || a === b);
const blank = (n) => [Array(n).fill(null), Array(n).fill(null)];
/** Immediate local hints. The server remains the authority. */
function problems(rows, c) {
  const out = [];
  const strip = (code) => c.fragments.find((f) => f.id === code.slice(0, -1));
  rows.forEach((row, r) =>
    row.forEach((code, col) => {
      if (!code) return;
      const f = strip(code),
        [l, e] = edges(f, code.slice(-1)),
        at = `${ROWS[r]} ${col}`;
      if (!f.slots.includes(col))
        out.push(
          `${at}: ${f.id} is permitted only in column ${f.slots.join(", ")}`,
        );
      if (col === 0 && f.id !== (r ? "B" : "A"))
        out.push(`${at}: this row begins with ${r ? "B" : "A"}`);
      const right = row[col + 1];
      if (right) {
        const [n] = edges(strip(right), right.slice(-1));
        if (!meets(e, n))
          out.push(
            `${at}: edge ${e} of ${f.id} does not meet ${n} of ${strip(right).id}`,
          );
      }
      if (col === 0 && l !== "^") out.push(`${at}: left margin needs ^`);
      if (col === c.length - 1 && e !== "$")
        out.push(`${at}: right margin needs $`);
    }),
  );
  return out;
}
function Workbench() {
  const { c, path, suffix, s } = useDesk();
  const dispatch = useDispatch();
  const { rows: saved, hand } = useSelector((v) => v.desk);
  const rows = saved || blank(c.length);
  const [typed, type] = useState(""),
    [result, show] = useState(null);
  useEffect(() => {
    if (!saved || saved[0].length !== c.length) dispatch(lay(blank(c.length)));
  }, [c]);
  useEffect(() => show(null), [saved, s.version]);
  const placed = new Set(
    rows
      .flat()
      .filter(Boolean)
      .map((x) => x.slice(0, -1)),
  );
  const key = rows.map((r) => r.map((x) => x || "_").join(".")).join("/");
  const held = hand && c.fragments.find((f) => f.id === hand);
  const hints = problems(rows, c);
  const check = async (k) => {
    try {
      show(await api(path + "/examine" + suffix, { key: k }));
    } catch (e) {
      show({ admitted: false, reasons: [e.message] });
    }
  };
  return (
    <section aria-labelledby="bench">
      <h2 id="bench">Arrange the strips</h2>
      <p>
        Select a strip, then select a position. A strip already there is
        exchanged. All controls work with Tab and Enter.
      </p>
      <p role="status" className="hand">
        {held
          ? `Holding ${held.id} "${held.words}". Permitted columns: ${held.slots.join(", ")}.`
          : "No strip is held."}
      </p>
      {rows.map((row, r) => (
        <div key={r} className="depo">
          <span className="rowname">{ROWS[r]}</span>
          <ol className="strips">
            {row.map((code, col) => {
              const f =
                code && c.fragments.find((f) => f.id === code.slice(0, -1));
              const fits = held?.slots.includes(col);
              return (
                <li
                  key={col}
                  className={
                    "strip slot" +
                    (fits ? " fits" : "") +
                    (f && hand === f.id ? " held" : "")
                  }
                >
                  <button
                    type="button"
                    aria-label={`${ROWS[r]} column ${col}: ${f ? code + " " + f.words : "empty"}${fits ? ", permitted" : ""}`}
                    onClick={() =>
                      hand
                        ? dispatch(place({ row: r, col }))
                        : f && dispatch(hold(f.id))
                    }
                  >
                    <small>{code || "column " + col}</small>
                    <span>{f ? f.words : fits ? "place here" : "empty"}</span>
                    {f && <small>{edges(f, code.slice(-1)).join(" · ")}</small>}
                  </button>
                  {f && (
                    <span className="tools">
                      {f.turn && (
                        <button
                          type="button"
                          aria-label={"Reverse " + f.id}
                          onClick={() => dispatch(reverse(f.id))}
                        >
                          ↻
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label={"Remove " + f.id}
                        onClick={() => dispatch(lift(f.id))}
                      >
                        ×
                      </button>
                    </span>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
      ))}
      {hints.length > 0 && (
        <ul className="alert alert-warning" aria-label="Placement problems">
          {hints.map((h) => (
            <li key={h}>{h}</li>
          ))}
        </ul>
      )}
      <p>
        <b>Text layout:</b> <code>{key}</code>
      </p>
      <button className="btn btn-primary" onClick={() => check(key)}>
        Check arrangement
      </button>{" "}
      <button
        className="btn btn-outline-secondary"
        onClick={() => dispatch(lay(blank(c.length)))}
      >
        Clear table
      </button>
      <form
        className="input-group my-3"
        onSubmit={(e) => {
          e.preventDefault();
          check(typed.trim());
        }}
      >
        <label className="input-group-text" htmlFor="typed">
          Manual order
        </label>
        <input
          id="typed"
          className="form-control"
          required
          value={typed}
          onChange={(e) => type(e.target.value)}
          placeholder="A+.Q+…/B+.W+…"
        />
        <button className="btn btn-primary">Check order</button>
      </form>
      {result && (
        <div
          role="status"
          className={
            "alert " + (result.admitted ? "alert-success" : "alert-danger")
          }
        >
          <b>{result.admitted ? "✓ Admitted" : "✕ Not admitted"}</b>
          {result.admitted
            ? ` as ${result.world.denied ? "a denial" : "an affirmation"}.`
            : ""}
          {result.reasons.length > 0 && (
            <ul>
              {result.reasons.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      <h3>Fragment tray</h3>
      <div className="tray">
        {c.fragments.map((t) => (
          <div key={t.id} className={placed.has(t.id) ? "placed" : ""}>
            <button
              type="button"
              aria-pressed={hand === t.id}
              onClick={() => dispatch(hold(t.id))}
            >
              <small>
                {t.id} · edges {t.marks[0]} {t.marks[1]}{" "}
                {t.turn ? "· reversible" : ""}
              </small>
              <span>{t.words}</span>
              <small>
                column {t.slots.join(", ")} ·{" "}
                {placed.has(t.id) ? "on table" : "in tray"}
              </small>
            </button>
            <details>
              <summary>Evidence for {t.id}</summary>
              <small>
                ink {t.ink}, fibres {t.fibres}, level {t.level}
              </small>
              <ul>
                {c.cards
                  .filter((k) => k.a === t.id || k.b === t.id)
                  .map((k, i) => (
                    <li key={i}>
                      {k.box}: {fact(k)} ({k.yes ? "yes" : "no"})
                    </li>
                  ))}
                {c.tests
                  .filter((k) => k.a === t.id || k.b === t.id)
                  .map((k) => (
                    <li key={k.id}>
                      {k.id}: {fact(k)} (
                      {s.readings.find((r) => r.test === k.id)?.answer ||
                        "unread"}
                      )
                    </li>
                  ))}
              </ul>
            </details>
          </div>
        ))}
      </div>
    </section>
  );
}
export function Table() {
  const { c, s } = useDesk();
  const f = s.finding,
    dispatch = useDispatch();
  const { chosen, pinned } = useSelector((v) => v.desk);
  const code =
    f.candidates.some((t) => t.key === chosen) || chosen === f.contrast
      ? chosen
      : f.candidates[0]?.key;
  return (
    <>
      <Finding f={f} />
      <div className="row g-4">
        <div className="col-lg-7">
          <Workbench />
        </div>
        <div className="col-lg-5">
          <h2>Ranked reconstructions</h2>
          {!f.candidates.length && (
            <p className="alert alert-danger">
              No arrangement satisfies the evidence. See the finding page for
              the smallest conflict.
            </p>
          )}
          <ol className="ranking">
            {f.candidates.map((t) => (
              <li key={t.key}>
                <button
                  type="button"
                  aria-pressed={t.key === code}
                  onClick={() => dispatch(choose(t.key))}
                >
                  <b>{t.denied ? "✕ Denial" : "✓ Affirmation"}</b> · weight{" "}
                  {pct(t.weight)} · {t.score.toFixed(3)}
                  <code>{t.key}</code>
                </button>
              </li>
            ))}
          </ol>
          {f.total > f.candidates.length && (
            <p>
              Showing {f.candidates.length} of {f.total}.
            </p>
          )}
          {code && (
            <>
              <Witness
                code={code}
                against={pinned && pinned !== code ? pinned : null}
                title="Selected reading"
              />
              <button
                className="btn btn-primary"
                onClick={() => dispatch(pin(code))}
              >
                Pin reading
              </button>{" "}
              {f.contrast && (
                <button
                  className="btn btn-outline-primary"
                  onClick={() => {
                    dispatch(pin(code));
                    dispatch(
                      choose(
                        code === f.contrast ? f.candidates[0].key : f.contrast,
                      ),
                    );
                  }}
                >
                  Show opposing reading
                </button>
              )}{" "}
              <button
                className="btn btn-outline-secondary"
                onClick={() =>
                  dispatch(lay(code.split("/").map((r) => r.split("."))))
                }
              >
                Lay on table
              </button>
              {pinned && pinned !== code && (
                <Witness code={pinned} against={code} title="Pinned reading" />
              )}
            </>
          )}
          <h3>Archive cards</h3>
          <p>
            At most {c.allowance} disputed box{c.allowance === 1 ? "" : "es"}{" "}
            allowed.
          </p>
          <ul>
            {c.cards.map((r, i) => (
              <li key={i}>
                <b>{r.box}</b>: {fact(r)}, recorded {r.yes ? "yes" : "no"}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </>
  );
}
