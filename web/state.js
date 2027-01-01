// Redux holds only the reader's own working state. Server state lives in
// useFolio, and every finding is derived from the folio version on display.
import { configureStore, createSlice } from "@reduxjs/toolkit";
const empty = { rows: null, chosen: "", pinned: "", hand: null };
const desk = createSlice({
  name: "desk",
  initialState: empty,
  reducers: {
    reset: () => empty,
    choose: (s, a) => {
      s.chosen = a.payload;
    },
    pin: (s, a) => {
      s.pinned = a.payload;
    },
    lay: (s, a) => {
      s.rows = a.payload;
      s.hand = null;
    },
    hold: (s, a) => {
      s.hand = s.hand === a.payload ? null : a.payload;
    },
    /** Puts the held strip at a position. An occupant is exchanged. */
    place: (s, { payload: { row, col } }) => {
      if (!s.hand) return;
      const code = s.rows.flat().find((c) => c?.slice(0, -1) === s.hand);
      const there = s.rows[row][col];
      if (code)
        s.rows = s.rows.map((r) => r.map((c) => (c === code ? there : c)));
      s.rows[row][col] = code || s.hand + "+";
      s.hand = null;
    },
    reverse: (s, { payload: id }) => {
      s.rows = s.rows.map((r) =>
        r.map((c) =>
          c?.slice(0, -1) === id ? id + (c.endsWith("+") ? "-" : "+") : c,
        ),
      );
    },
    lift: (s, { payload: id }) => {
      s.rows = s.rows.map((r) =>
        r.map((c) => (c?.slice(0, -1) === id ? null : c)),
      );
      s.hand = null;
    },
  },
});
const status = createSlice({
  name: "status",
  initialState: { kind: "idle", text: "" },
  reducers: { report: (_, a) => a.payload },
});
export const { reset, choose, pin, lay, hold, place, reverse, lift } =
  desk.actions;
export const { report } = status.actions;
export const store = configureStore({
  reducer: { desk: desk.reducer, status: status.reducer },
});
