import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "./api.js";
import { useDesk, useResource } from "./hooks.js";
import { Finding, ROWS, Wait, Witness, fact, num, pct } from "./parts.jsx";
export function Journal() {
  const { s, live, id, path, past } = useDesk();
  const go = useNavigate();
  const events = useResource(path + "/events?live=" + live.version);
  const [drop, compare] = useState("");
  const other = useResource(
    drop ? `${path}/analysis?at=${s.version}&${drop}` : "",
  );
  const visit = (v) =>
    go(`/folio/${id}/journal` + (v === null ? "" : "?at=" + v));
  return (
    <>
      <h2>Journal at version {s.version}</h2>
      <div className="actions">
        <label>
          Version{" "}
          <select
            className="form-select d-inline-block w-auto"
            value={past ? s.version : "live"}
            onChange={(e) =>
              visit(e.target.value === "live" ? null : e.target.value)
            }
          >
            <option value="live">Live ({live.version})</option>
            {Array.from({ length: live.version + 1 }, (_, v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </label>
      </div>
      <Finding f={s.finding} />
      <div className="row g-4">
        <section className="col-md-7">
          <h3>Accepted commands</h3>
          <Wait of={events}>
            {(list) => (
              <ol className="journal">
                {list.map((e) => {
                  const later = list.find(
                    (x) =>
                      x.version > e.version &&
                      x.command.action === "revise" &&
                      x.command.test === e.command.test,
                  );
                  const evidence = ["record", "revise"].includes(
                    e.command.action,
                  );
                  return (
                    <li
                      key={e.seq}
                      className={e.version === s.version ? "now" : ""}
                    >
                      <button
                        className="btn btn-sm btn-outline-primary"
                        onClick={() => visit(e.version)}
                      >
                        v{e.version}
                      </button>{" "}
                      <b>{e.command.action}</b> {e.command.test}{" "}
                      {e.command.answer} by {e.actor}
                      {e.command.reason && <p>Reason: {e.command.reason}</p>}
                      {evidence && later && (
                        <p>
                          <b>Superseded</b> by version {later.version}:{" "}
                          {later.command.answer}. Reason: {later.command.reason}
                        </p>
                      )}
                      <br />
                      <small>
                        {new Date(e.at).toLocaleString()} · request{" "}
                        {e.request || "not recorded"}
                      </small>
                    </li>
                  );
                })}
                {!list.length && <li>No command has been accepted.</li>}
              </ol>
            )}
          </Wait>
        </section>
        <section className="col-md-5">
          <h3>Evidence in force</h3>
          {!s.readings.length && <p>No modern reading.</p>}
          {s.readings.map((r) => (
            <p key={r.test}>
              <b>{r.test}</b> {r.answer}, revision {r.revision}{" "}
              <button
                className="btn btn-sm btn-outline-secondary"
                onClick={() => compare("omit=" + r.test)}
              >
                Without {r.test}
              </button>{" "}
              <button
                className="btn btn-sm btn-outline-secondary"
                onClick={() => compare("blank=" + r.test)}
              >
                If {r.test} were blank
              </button>
            </p>
          ))}
          {drop && (
            <>
              <h4>Temporary comparison: {drop.replace("=", " ")}</h4>
              <p>This changes no evidence, credit or patch.</p>
              <Wait of={other}>{(f) => <Finding f={f} />}</Wait>
            </>
          )}
        </section>
      </div>
    </>
  );
}
function Proof({ x }) {
  const sizes = (r) => (
    <ul>
      {r.search.map((t) => (
        <li key={t.size}>
          Size {t.size}: {t.tested} subsets tested, {t.successful} succeed
        </li>
      ))}
    </ul>
  );
  const set = (v) => (v?.length ? v.join(", ") : "empty set");
  return (
    <>
      <p>{x.note}</p>
      {x.minimum && (
        <>
          <p>
            Smallest decisive readings: <b>{set(x.minimum.set)}</b>
          </p>
          {sizes(x.minimum)}
          <details>
            <summary>
              Why the opposite is impossible ({x.eliminated.length} arrangements
              excluded)
            </summary>
            <ul>
              {x.eliminated.map((e) => (
                <li key={e.key}>
                  <code>{e.key}</code> excluded by {e.by}
                </li>
              ))}
            </ul>
          </details>
        </>
      )}
      {x.core && (
        <>
          <p>
            Smallest inconsistent readings: <b>{set(x.core.set)}</b>
          </p>
          {sizes(x.core)}
          <p>
            Smallest withdrawal that restores an arrangement:{" "}
            <b>{x.withdrawal.set ? set(x.withdrawal.set) : "none exists"}</b>
          </p>
          {sizes(x.withdrawal)}
        </>
      )}
    </>
  );
}
export function FindingPage() {
  const { s, c, role, send, path, id, suffix, past } = useDesk();
  const f = s.finding;
  const at = suffix || "?at=" + s.version;
  const proof = useResource(path + "/explanation" + at);
  const [fault, fail] = useState("");
  const [allowance, allow] = useState("");
  const question = useResource(
    allowance === "" ? "" : `${path}/analysis${at}&allowance=${allowance}`,
  );
  async function download() {
    try {
      fail("");
      const pack = await api(path + "/package" + at);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(
        new Blob([JSON.stringify(pack, null, 2)], { type: "application/json" }),
      );
      a.download = `${id}-v${s.version}.package.json`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e) {
      fail(e.message);
    }
  }
  return (
    <>
      <h2>Finding for {id}</h2>
      <Finding f={f} />
      <p>
        Version {s.version} · collection {f.revisions.collection} · model{" "}
        {f.revisions.model} · {s.phase}
      </p>
      <div className="actions">
        {!past && role === "historian" && s.phase === "Review" && (
          <button
            className="btn btn-primary"
            onClick={() => send({ action: "publish" })}
          >
            Publish finding
          </button>
        )}
        {!past && role === "historian" && s.phase === "Study" && (
          <p>The curator must submit this folio before publication.</p>
        )}
        <button className="btn btn-outline-primary" onClick={download}>
          Download evidence package
        </button>
        <button className="btn btn-outline-secondary" onClick={() => print()}>
          Print finding
        </button>
      </div>
      {fault && (
        <p role="alert" className="alert alert-danger">
          {fault}
        </p>
      )}
      {s.label && (
        <blockquote className="label">
          <h3>Museum label</h3>
          <p>{s.label}</p>
          <small>{s.label.split(/\s+/).length} words</small>
        </blockquote>
      )}
      <h3>Smallest explanation</h3>
      <Wait of={proof}>{(x) => <Proof x={x} />}</Wait>
      <div className="row g-3">
        {[
          ["denial", "Strongest denial"],
          ["affirmation", "Strongest affirmation"],
        ].map(([k, title]) => {
          const w = f.strongest[k],
            other = f.strongest[k === "denial" ? "affirmation" : "denial"];
          return (
            <div className="col-lg-6" key={k}>
              {w ? (
                <Witness code={w.key} against={other?.key} title={title} />
              ) : (
                <div className="paper">
                  <h3>{title}</h3>
                  <p>No surviving arrangement supports this reading.</p>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {f.comparison && (
        <>
          <h3>What separates them</h3>
          <p>
            Changed positions:{" "}
            {f.comparison.positions
              .map(
                (p) =>
                  `${ROWS[p.row]} ${p.col} (${p.denial} or ${p.affirmation})`,
              )
              .join("; ")}
          </p>
          <ul>
            {f.comparison.cards.map((k, i) => (
              <li key={i}>
                {k.box}: {k.text}, recorded {k.recorded}. Denial: {k.denial}.
                Affirmation: {k.affirmation}.
              </li>
            ))}
            {f.comparison.inspections.map((k) => (
              <li key={k.test}>
                {k.test}: {k.text}, read {k.answer}
              </li>
            ))}
          </ul>
          <p>
            Largest seam differences in log score, denial minus affirmation:
          </p>
          <ol>
            {f.comparison.seams.slice(0, 3).map((d) => (
              <li key={d.row + "-" + d.col}>
                {ROWS[d.row]} {d.denial} against {d.affirmation}:{" "}
                {d.difference.toFixed(3)}
              </li>
            ))}
          </ol>
        </>
      )}
      <h3>If the ranking model were constant</h3>
      <p>
        Every seam would have probability {pct(f.constant.probability)}, and the
        weight for denial would be {pct(f.constant.confidence)} instead of{" "}
        {pct(f.confidence)}. The finding, the counts and the opposing pairs do
        not depend on the model.
      </p>
      <p>
        These weights multiply seams as if they were independent. Seams share
        strips, so the weight is a ranking aid and never proof.
      </p>
      <h3>Temporary research question</h3>
      <label>
        Disputed boxes allowed{" "}
        <select
          className="form-select d-inline-block w-auto"
          value={allowance}
          onChange={(e) => allow(e.target.value)}
        >
          <option value="">Official ({c.allowance})</option>
          {[0, 1, 2, 3].map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
      </label>
      {allowance !== "" && (
        <Wait of={question}>{(q) => <Finding f={q} />}</Wait>
      )}
    </>
  );
}
