import React, { useState } from "react";
import { useDesk, useResource } from "./hooks.js";
import { Finding, Wait, fact, num, pct } from "./parts.jsx";
function Values({ v }) {
  return (
    <>
      worst {num(v.worst)} · expected {num(v.expected)} · cost {num(v.cost)}
    </>
  );
}
function Branches({ list }) {
  return (
    <ul className="policy">
      {list.map((b) => (
        <li key={b.answer}>
          <b>{b.answer}</b> ({pct(b.probability)}): {b.size} arrangements,{" "}
          {b.pairs} pairs, {b.budget} credits left. Then <b>{b.decision}</b>,{" "}
          <Values v={b.value} />
          {b.answer === "blank" && <em> The one blank is now used.</em>}
          {b.policy && b.pairs > 0 && (
            <details>
              <summary>Next level: {b.policy.length} decisions</summary>
              <ul>
                {b.policy.map((c, i) => (
                  <li key={c.id}>
                    {i === 0 ? "★ " : ""}
                    <b>{c.id}</b> <Values v={c} />
                    {c.branches.length > 0 && <Branches list={c.branches} />}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </li>
      ))}
    </ul>
  );
}
export function Planning() {
  const { s, path, suffix } = useDesk();
  const plan = useResource(path + "/plan" + (suffix || "?at=" + s.version));
  return (
    <>
      <Finding f={s.finding} />
      <h2>Inspection planning</h2>
      <Wait of={plan}>
        {(p) => (
          <>
            {p.suspended && (
              <p className="alert alert-warning">{p.suspended}</p>
            )}
            {p.preferred && (
              <div className="paper">
                <h3>Preferred decision: {p.preferred}</h3>
                <p>
                  <Values v={p.choices[0]} />
                </p>
                <p>
                  The cheapest-first rule starts with {p.cheapest.id}:{" "}
                  <Values v={p.cheapest} />
                </p>
                <small>
                  {p.states} distinct states examined in{" "}
                  {p.milliseconds.toFixed(1)} ms. Budget {p.budget}. Blank{" "}
                  {p.blankAvailable ? "possible (20%)" : "already used"}.
                </small>
              </div>
            )}
            <p>
              Order: smallest worst, then expected, then cost, then identifier.
              STOP wins an exact tie.
            </p>
            {p.choices.map((c, i) => (
              <details key={c.id} className="choice">
                <summary>
                  {i === 0 ? "★ " : ""}
                  <b>{c.id}</b> <Values v={c} />
                </summary>
                {c.branches.length ? (
                  <Branches list={c.branches} />
                ) : (
                  <p>
                    Keep the present {num(c.worst)} opposing pairs and spend
                    nothing.
                  </p>
                )}
              </details>
            ))}
          </>
        )}
      </Wait>
    </>
  );
}
function Correction() {
  const { s, send } = useDesk();
  const open = s.readings.filter((r) => r.answer !== "blank");
  const [test, pick] = useState(""),
    [reason, write] = useState("");
  const r = open.find((x) => x.test === test) || open[0];
  if (!r)
    return (
      <p>
        No yes or no reading can be corrected. A blank never becomes evidence.
      </p>
    );
  const answer = r.answer === "yes" ? "no" : "yes";
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (
          await send({
            action: "revise",
            test: r.test,
            answer,
            reason: reason.trim(),
          })
        )
          write("");
      }}
    >
      <label className="form-label">
        Reading
        <select
          className="form-select"
          value={r.test}
          onChange={(e) => pick(e.target.value)}
        >
          {open.map((x) => (
            <option key={x.test} value={x.test}>
              {x.test}: {x.answer}, revision {x.revision}
            </option>
          ))}
        </select>
      </label>
      <label className="form-label">
        Reason
        <input
          className="form-control"
          required
          maxLength={500}
          value={reason}
          onChange={(e) => write(e.target.value)}
        />
      </label>
      <button className="btn btn-primary" disabled={!reason.trim()}>
        Correct {r.test} to {answer}
      </button>
    </form>
  );
}
export function Inspections() {
  const { s, c, role, send, past } = useDesk();
  const act = !past;
  const status = (t) => {
    const r = s.readings.find((r) => r.test === t.id);
    if (r) return `read ${r.answer}, revision ${r.revision}`;
    if (s.pending === t.id) return "pending";
    const gone = t.patches.filter((p) => s.patches.used.includes(p));
    if (gone.length)
      return "unavailable: patch " + gone.join(", ") + " consumed";
    if (t.cost > s.budget) return "unavailable: needs " + t.cost + " credits";
    return "available";
  };
  return (
    <>
      <Finding f={s.finding} />
      <h2>Inspections</h2>
      <p>
        <b>{s.budget}</b> of {c.budget} credits left. Free patches:{" "}
        {s.patches.free.join(", ") || "none"}. Consumed:{" "}
        {s.patches.used.join(", ") || "none"}.
      </p>
      {past && (
        <p className="alert alert-info">Historical versions are read-only.</p>
      )}
      <div className="actions">
        {act && role === "curator" && s.phase === "Sealed" && (
          <button
            className="btn btn-primary"
            onClick={() => send({ action: "open" })}
          >
            Open collection
          </button>
        )}
        {act && role === "curator" && s.phase === "Study" && (
          <button
            className="btn btn-outline-primary"
            onClick={() => send({ action: "submit" })}
          >
            Submit for review
          </button>
        )}
      </div>
      {s.pending && (
        <div className="paper">
          <h3>Pending: {s.pending}</h3>
          <p>{fact(c.tests.find((t) => t.id === s.pending))}?</p>
          {act && role === "examiner" ? (
            ["yes", "no", "blank"].map((answer) => (
              <button
                key={answer}
                className="btn btn-primary me-2"
                disabled={
                  answer === "blank" &&
                  s.readings.some((r) => r.answer === "blank")
                }
                onClick={() =>
                  send({ action: "record", test: s.pending, answer })
                }
              >
                Record {answer}
              </button>
            ))
          ) : (
            <p>Waiting for the examiner.</p>
          )}
        </div>
      )}
      <ul className="tests">
        {c.tests.map((t) => (
          <li key={t.id}>
            <div>
              <b>{t.id}</b> {fact(t)}?
              <br />
              <small>
                cost {t.cost} · patches {t.patches.join(", ")} · {status(t)}
              </small>
            </div>
            {act &&
              role === "curator" &&
              s.phase === "Study" &&
              s.finding.total > 0 &&
              s.available.includes(t.id) && (
                <button
                  className="btn btn-primary btn-sm"
                  onClick={() =>
                    confirm(
                      `Authorise ${t.id}? It spends ${t.cost} and consumes ${t.patches.join(", ")} permanently.`,
                    ) && send({ action: "authorise", test: t.id })
                  }
                >
                  Use {t.id}
                </button>
              )}
          </li>
        ))}
      </ul>
      {act && role === "examiner" && s.phase === "Study" && (
        <>
          <h3>Correct a transcript</h3>
          <Correction />
        </>
      )}
    </>
  );
}
