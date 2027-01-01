import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  HashRouter,
  Navigate,
  NavLink,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { Provider, useDispatch, useSelector } from "react-redux";
import "bootstrap/dist/css/bootstrap.min.css";
import "./style.css";
import { api } from "./api.js";
import { Folio, useCommand, useFolio, useResource } from "./hooks.js";
import { report, reset, store } from "./state.js";
import { Table } from "./table.jsx";
import { Inspections, Planning } from "./inspections.jsx";
import { FindingPage, Journal } from "./records.jsx";
import { Wait } from "./parts.jsx";
const ROLES = {
  curator: "Conservation",
  examiner: "Transcription",
  historian: "Publication",
};
function Login({ enter, notice }) {
  const [name, user] = useState("curator"),
    [password, pass] = useState(""),
    [error, msg] = useState(""),
    [busy, wait] = useState(false);
  async function login(e) {
    e.preventDefault();
    wait(true);
    try {
      const info = await api("login", { name, password });
      sessionStorage.token = info.token;
      sessionStorage.role = info.role;
      enter(info.role);
    } catch (x) {
      msg(
        x.status === 401 ? "That password does not open this desk." : x.message,
      );
      wait(false);
    }
  }
  return (
    <main className="container auth">
      <small>ROYAL ARCHIVE / THE TWO DEPOSITIONS</small>
      <h1>Palimpsest</h1>
      <p>One word survives. Which account did it belong to?</p>
      {notice && (
        <p className="alert alert-warning" role="status">
          {notice}
        </p>
      )}
      <form onSubmit={login}>
        <label className="form-label">
          Console
          <select
            className="form-select"
            value={name}
            onChange={(e) => user(e.target.value)}
          >
            {Object.keys(ROLES).map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <label className="form-label">
          Password
          <input
            className="form-control"
            required
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => pass(e.target.value)}
          />
        </label>
        <button className="btn btn-primary" disabled={busy}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
        {error && (
          <p role="alert" className="alert alert-danger mt-3">
            {error}
          </p>
        )}
      </form>
    </main>
  );
}
function Status({ error, retry, refresh }) {
  const s = useSelector((v) => v.status);
  const shown = error ? { kind: error.kind, text: error.message } : s;
  if (shown.kind === "idle") return null;
  const tone = {
    accepted: "success",
    pending: "info",
    rejected: "danger",
    disconnected: "warning",
    expired: "warning",
  }[shown.kind];
  return (
    <div
      role={shown.kind === "rejected" ? "alert" : "status"}
      className={"alert alert-" + tone}
    >
      <b>{shown.kind}</b> {shown.text}{" "}
      {retry && (
        <button className="btn btn-sm btn-primary" onClick={retry}>
          Retry safely
        </button>
      )}{" "}
      {shown.kind !== "pending" && (
        <button className="btn btn-sm btn-outline-secondary" onClick={refresh}>
          Refresh
        </button>
      )}
    </div>
  );
}
function Desk({ role, logout }) {
  const { id } = useParams();
  const [query] = useSearchParams();
  const at = query.get("at");
  const go = useNavigate(),
    here = useLocation(),
    dispatch = useDispatch();
  const [name, rename] = useState(id);
  const { live, error, refresh, set } = useFolio(id);
  const path = "api/folio/" + id;
  const suffix = at === null ? "" : "?at=" + encodeURIComponent(at);
  const past = useResource(at === null ? "" : path + suffix);
  // The folio keeps its own collection, so reload it when the folio changes.
  const shelf = useResource(live ? "api/collection?folio=" + id : "");
  const { send, retry } = useCommand(path, live?.version, set);
  useEffect(() => rename(id), [id]);
  const expired = [error, past.error, shelf.error].some(
    (e) => e?.kind === "expired",
  );
  const status = useSelector((v) => v.status.kind);
  useEffect(() => {
    if (expired || status === "expired")
      logout("Your session expired. Sign in to return to this page.");
  }, [expired, status]);
  const tab = (to, text) => (
    <NavLink to={`/folio/${id}/${to}${at === null ? "" : "?at=" + at}`}>
      {text}
    </NavLink>
  );
  const s = at === null ? live : past.data;
  const c = shelf.data;
  return (
    <main className="container py-3">
      <header>
        <b>
          Palimpsest / {role} · {ROLES[role]}
        </b>
        <form
          className="d-flex"
          onSubmit={(e) => {
            e.preventDefault();
            dispatch(reset());
            dispatch(report({ kind: "idle", text: "" }));
            go(`/folio/${name}/` + here.pathname.split("/").pop());
          }}
        >
          <input
            className="form-control"
            aria-label="Folio"
            value={name}
            onChange={(e) => rename(e.target.value)}
            pattern="[a-z0-9\-]{1,40}"
            title="1 to 40 lowercase letters, digits or hyphens"
            required
          />
          <button className="btn btn-outline-primary">Load</button>
        </form>
        <button
          className="btn btn-outline-secondary"
          onClick={() => logout("")}
        >
          Sign out
        </button>
      </header>
      <nav aria-label="Folio pages">
        {tab("table", "Reading table")}
        {tab("planning", "Planning")}
        {tab("inspections", "Inspections")}
        {tab("journal", "Journal")}
        {tab("finding", "Finding")}
      </nav>
      <Status error={error} retry={retry} refresh={refresh} />
      {at !== null && (
        <p className="alert alert-info" role="status">
          <b>Historical view</b> of version {at}. It stays here until you leave
          it.{" "}
          <button
            className="btn btn-sm btn-primary"
            onClick={() => go(here.pathname)}
          >
            Return to live
          </button>
        </p>
      )}
      {past.error && (
        <p role="alert" className="alert alert-danger">
          {past.error.message}
        </p>
      )}
      {s && c && live ? (
        <Folio.Provider
          value={{
            s,
            live,
            c,
            path,
            id,
            send,
            role,
            suffix,
            past: at !== null,
          }}
        >
          <p className="where">
            <b>{c.name}</b> · folio {id} · {s.phase} · version {s.version} ·{" "}
            {s.budget} credits left
          </p>
          <Routes>
            <Route path="table" element={<Table />} />
            <Route path="planning" element={<Planning />} />
            <Route path="inspections" element={<Inspections />} />
            <Route path="journal" element={<Journal />} />
            <Route path="finding" element={<FindingPage />} />
            <Route
              path="*"
              element={<Navigate to={`/folio/${id}/table`} replace />}
            />
          </Routes>
        </Folio.Provider>
      ) : (
        !past.error && (
          <Wait of={{ loading: !error, error: shelf.error }}>{() => null}</Wait>
        )
      )}
    </main>
  );
}
function App() {
  const [role, enter] = useState(sessionStorage.role || "");
  const [notice, tell] = useState("");
  const logout = (why) => {
    sessionStorage.clear();
    store.dispatch(reset());
    store.dispatch(report({ kind: "idle", text: "" }));
    tell(why);
    enter("");
  };
  // The address is untouched while the login form shows, so the intended
  // destination opens after signing in.
  if (!role)
    return (
      <Login
        enter={(r) => {
          tell("");
          enter(r);
        }}
        notice={notice}
      />
    );
  return (
    <Routes>
      <Route
        path="/folio/:id/*"
        element={<Desk role={role} logout={logout} />}
      />
      <Route
        path="*"
        element={<Navigate to="/folio/citadel/table" replace />}
      />
    </Routes>
  );
}
createRoot(document.getElementById("root")).render(
  <Provider store={store}>
    <HashRouter>
      <App />
    </HashRouter>
  </Provider>,
);
