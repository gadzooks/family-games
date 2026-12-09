import { useEffect, useRef } from "react";

/**
 * Should a key press be left alone? Typing in chat, keys with Ctrl/⌘/Alt held, held-down
 * repeats, and anything while a dialog (rules, settings, scores) is open.
 */
export function ignoreKey(e: KeyboardEvent): boolean {
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return true;
  const t = e.target as HTMLElement | null;
  if (t?.closest?.("input, textarea, select, [contenteditable]")) return true;
  // Enter and Space already "press" a focused button; don't do our thing on top.
  if ((e.key === "Enter" || e.key === " ") && t?.closest?.("button, a")) return true;
  return typeof document !== "undefined" && !!document.querySelector("dialog[open]");
}

/** The name a key is looked up by, all lower case: "arrowleft", "enter", "escape", "r", " ". */
export const keyName = (e: KeyboardEvent) => e.key.toLowerCase();

/**
 * The next item after (dir 1) or before (dir −1) `current`, wrapping round. With nothing
 * highlighted yet, → starts at the first item and ← at the last.
 */
export function step<T>(items: readonly T[], current: T | null, dir: 1 | -1): T | null {
  if (items.length === 0) return null;
  const i = current === null ? -1 : items.indexOf(current);
  if (i === -1) return (dir === 1 ? items[0] : items[items.length - 1]) ?? null;
  return items[(i + dir + items.length) % items.length] ?? null;
}

/** Key bindings for ← → (and A / D) that move a highlight through `items`. */
export function cursorKeys<T>(
  items: readonly T[],
  current: T | null,
  set: (item: T | null) => void,
): Record<string, () => void> {
  const go = (dir: 1 | -1) => () => set(step(items, current, dir));
  return { arrowright: go(1), d: go(1), arrowleft: go(-1), a: go(-1) };
}

/**
 * Keyboard shortcuts for a board: `keys` maps a key name (see keyName) to what it does.
 * Only listens while `enabled` (your seat, connected, not just watching).
 */
export function useGameKeys(keys: Record<string, (() => void) | undefined>, enabled: boolean) {
  const latest = useRef(keys);
  latest.current = keys;
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (ignoreKey(e)) return;
      const run = latest.current[keyName(e)];
      if (!run) return;
      e.preventDefault();
      run();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled]);
}
