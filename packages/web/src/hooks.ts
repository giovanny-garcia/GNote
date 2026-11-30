import { useCallback, useEffect, useRef, useState } from "react";
import { subscribe } from "./api";

/** Load data, and reload it whenever the vault changes. */
export function useLive<T>(load: () => Promise<T>, deps: unknown[]): { data?: T; error?: string; reload: () => void } {
  const [state, setState] = useState<{ data?: T; error?: string }>({});
  const seq = useRef(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(() => {
    const n = ++seq.current;
    load().then(
      (data) => n === seq.current && setState({ data }),
      (e: Error) => n === seq.current && setState({ error: e.message }),
    );
  }, deps);
  useEffect(() => {
    run();
    return subscribe(run);
  }, [run]);
  return { ...state, reload: run };
}

export function useDebounced<T>(value: T, ms = 200): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** Subsequence fuzzy match; returns a score (higher is better) or -1. */
export function fuzzy(query: string, text: string): number {
  const q = query.toLowerCase().trim();
  const t = text.toLowerCase();
  if (!q) return 0;
  const idx = t.indexOf(q);
  if (idx >= 0) return 1000 - idx * 2 - (t.length - q.length) * 0.1 + (idx === 0 ? 500 : 0);
  let ti = 0;
  let score = 0;
  let last = -2;
  for (const ch of q) {
    if (ch === " ") continue;
    const found = t.indexOf(ch, ti);
    if (found < 0) return -1;
    score += found === last + 1 ? 10 : 1;
    last = found;
    ti = found + 1;
  }
  return score - t.length * 0.05;
}
