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

/** A key a game listens for, as the shortcuts dialog (H) shows it. */
export interface Shortcut {
  /** As printed: "R", "Enter", "←". */
  keys: readonly string[];
  does: string;
}

/** Printed keys that answer to more than their own letter (see keyName). */
const KEY_NAMES: Record<string, readonly string[]> = {
  "←": ["arrowleft", "a"],
  "→": ["arrowright", "d"],
  Enter: ["enter"],
  Space: [" "],
  Esc: ["escape"],
};
const namesOf = (printed: string) => KEY_NAMES[printed] ?? [printed.toLowerCase()];

/**
 * A board's shortcuts: what each does, keyed by an id of the board's choosing. The same
 * list drives the board's key handling (useGameKeys) and the shortcuts dialog, so the two
 * can't drift apart.
 */
export type GameKeys<K extends string = string> = Record<K, Shortcut>;

/** What a shortcut does when pressed; told which printed key it was ("←" or "→", "1" or "2"). */
export type KeyHandler = (key: string) => unknown;

/** A ← / → handler that moves a highlight through `items` (A / D work too). */
export function moveCursor<T>(
  items: readonly T[],
  current: T | null,
  set: (item: T | null) => void,
): KeyHandler {
  return (key) => set(step(items, current, key === "←" ? -1 : 1));
}

/**
 * Each key name (see keyName) a list answers to, with the shortcut it runs and how it's
 * printed. Throws if two shortcuts claim the same key (only one could ever run);
 * use-game-keys.test.ts checks every game's list against this.
 */
export function keyBindings<K extends string>(list: GameKeys<K>) {
  const byName = new Map<string, { id: K; printed: string }>();
  for (const id of Object.keys(list) as K[]) {
    for (const printed of list[id].keys) {
      for (const name of namesOf(printed)) {
        const taken = byName.get(name);
        if (taken) throw new Error(`"${printed}" (${id}) is already ${taken.id}'s key`);
        byName.set(name, { id, printed });
      }
    }
  }
  return byName;
}

/**
 * Keyboard shortcuts for a board: one handler per entry in its `GameKeys` list (the type
 * checker insists on every one). Only listens while `enabled` (your seat, connected, not
 * just watching).
 */
export function useGameKeys<K extends string>(
  list: GameKeys<K>,
  handlers: Record<K, KeyHandler>,
  enabled: boolean,
) {
  const latest = useRef(handlers);
  latest.current = handlers;
  useEffect(() => {
    if (!enabled) return;
    const byName = keyBindings(list);
    const onKey = (e: KeyboardEvent) => {
      if (ignoreKey(e)) return;
      const hit = byName.get(keyName(e));
      if (!hit) return;
      e.preventDefault();
      latest.current[hit.id](hit.printed);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled, list]);
}
