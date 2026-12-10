import { useEffect, useRef, useState } from "react";

export interface Transient<E> {
  /** Changes with every new batch, to restart the animations. */
  id: number;
  events: E[];
}

/**
 * The events of the latest change to `view` (as `diff` finds them between two
 * snapshots), kept for `ms` so banners and animations can play, then cleared. `reset`
 * clears them early on a view where they no longer belong (e.g. a rematch).
 */
export function useTransient<V, E>(
  view: V,
  diff: (prev: V, next: V) => E[],
  ms: number,
  reset?: (view: V) => boolean,
): Transient<E> | null {
  const prev = useRef(view);
  const nextId = useRef(0);
  const [current, setCurrent] = useState<Transient<E> | null>(null);
  // Read through refs, so a new function each render doesn't re-run the diff.
  const fns = useRef({ diff, reset });
  fns.current = { diff, reset };
  useEffect(() => {
    const events = fns.current.diff(prev.current, view);
    prev.current = view;
    if (events.length) setCurrent({ id: ++nextId.current, events });
    else if (fns.current.reset?.(view)) setCurrent(null);
  }, [view]);
  useEffect(() => {
    if (!current) return;
    const t = setTimeout(() => setCurrent(null), ms);
    return () => clearTimeout(t);
  }, [current, ms]);
  return current;
}
