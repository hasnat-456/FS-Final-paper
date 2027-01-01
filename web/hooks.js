import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { useDispatch } from "react-redux";
import { api } from "./api.js";
import { report } from "./state.js";
export const Folio = createContext(null);
export const useDesk = () => useContext(Folio);
/** Live folio, polled every four seconds so desks agree within ten. */
export function useFolio(id) {
  const [live, set] = useState(null),
    [error, fail] = useState(null);
  const refresh = useCallback(async () => {
    try {
      const s = await api("api/folio/" + id);
      // A slow poll must not replace a newer accepted version.
      set((old) => (old && old.version > s.version ? old : s));
      fail(null);
    } catch (e) {
      fail(e);
    }
  }, [id]);
  useEffect(() => {
    set(null);
    refresh();
    const t = setInterval(refresh, 4000);
    return () => clearInterval(t);
  }, [refresh]);
  return { live, error, refresh, set };
}
/** Loads a derived resource again whenever its path changes. */
export function useResource(path) {
  const [state, set] = useState({ data: null, error: null });
  useEffect(() => {
    let current = true;
    set({ data: null, error: null });
    if (path)
      api(path)
        .then((data) => current && set({ data, error: null }))
        .catch((error) => current && set({ data: null, error }));
    return () => {
      current = false;
    };
  }, [path]);
  return { ...state, loading: !!path && !state.data && !state.error };
}
/**
 * Sends a command. If the reply is lost, the same key is kept, so pressing
 * Retry returns the original success instead of spending twice.
 */
export function useCommand(path, version, accept) {
  const dispatch = useDispatch();
  const unsure = useRef(null);
  const [retry, offer] = useState(false);
  const post = async (body) => {
    dispatch(report({ kind: "pending", text: `Sending ${body.action}…` }));
    try {
      const s = await api(path, body);
      unsure.current = null;
      offer(false);
      accept(s);
      dispatch(
        report({
          kind: "accepted",
          text: `Accepted: ${body.action} ${body.test || ""} is version ${s.version}.`,
        }),
      );
      return true;
    } catch (e) {
      const lost = e.kind === "disconnected";
      unsure.current = lost ? body : null;
      offer(lost);
      dispatch(
        report({
          kind: e.kind,
          text: lost
            ? "No reply arrived. The command may have been accepted. Retry is safe because it reuses the same key."
            : "Rejected: " + e.message,
        }),
      );
      return false;
    }
  };
  return {
    send: (body) => post({ ...body, version, key: crypto.randomUUID() }),
    retry: retry ? () => post(unsure.current) : null,
  };
}
