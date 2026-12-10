import { useEffect, useRef } from "react";
import type { GameKeys, Shortcut } from "../hooks/use-game-keys";

/** The room's keys for a move waiting with an Undo bar (routes/room.tsx binds them). */
export const UNDO_KEYS = {
  undo: { keys: ["U", "Esc"], does: "Undo a move that's waiting" },
  now: { keys: ["Space"], does: "Send a waiting move now; playing alone, hurry the computers" },
} satisfies GameKeys;

/** Keys that work the same in every game. */
const COMMON: Shortcut[] = [
  // ← → (A / D work too) and Enter are in each game's own list: what they pick differs.
  UNDO_KEYS.undo,
  UNDO_KEYS.now,
  { keys: ["H"], does: "Show these shortcuts (? works too)" },
];

/**
 * The keyboard shortcuts, for the game being played (`extra`) and for every game. A native
 * <dialog>, like Settings: backdrop, focus trap and Esc for free.
 */
export function ShortcutsDialog({
  gameName,
  extra = [],
  onClose,
}: {
  gameName?: string;
  extra?: readonly Shortcut[];
  onClose(): void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-label="Keyboard shortcuts"
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={() => {}}
      className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-3xl bg-paper p-0 text-ink shadow-2xl backdrop:bg-ink/45"
      data-shortcuts=""
    >
      <div className="flex flex-col gap-5 p-5">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-2xl font-black">Keyboard shortcuts</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex size-9 items-center justify-center rounded-full bg-ink/8 text-lg font-bold"
          >
            ✕
          </button>
        </div>
        {extra.length > 0 && <Keys title={gameName ?? "This game"} list={extra} />}
        <Keys title="Every game" list={COMMON} />
      </div>
    </dialog>
  );
}

function Keys({ title, list }: { title: string; list: readonly Shortcut[] }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="font-display text-lg font-black leading-tight">{title}</h3>
      <ul className="flex flex-col gap-1.5">
        {list.map((s) => (
          <li key={s.does} className="flex items-baseline gap-3 text-sm">
            <span className="flex w-24 shrink-0 gap-1">
              {s.keys.map((k) => (
                <kbd
                  key={k}
                  className="min-w-7 rounded-lg bg-white px-1.5 py-0.5 text-center font-mono text-xs font-bold shadow-[0_2px_0_rgb(0_0_0/0.15)] ring-1 ring-ink/15"
                >
                  {k}
                </kbd>
              ))}
            </span>
            <span className="text-ink/75">{s.does}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
