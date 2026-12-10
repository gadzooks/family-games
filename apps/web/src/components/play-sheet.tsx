// The sheet that opens when a game is tapped, on the home page and in a room: the game's
// tile is "picked up" into a header in its own colours (its picture comes alive), and
// below it the ways to sit down. Pages fill the body with `Choice`s and the `LevelPicker`.
import { getGame } from "@fg/games";
import type { BotLevelName } from "@fg/protocol";
import { type ReactNode, useEffect, useRef } from "react";
import { GAME_BG, GameArt, useLivelyArt } from "../games/art";
import { gameUi } from "../games/registry";

/** Games drawn on a light background need dark text on the sheet's coloured header. */
const LIGHT_ART = new Set(["qwixx", "tictactoe"]);

/** The picture plays once the photo has dropped into place (see `animate-photo-drop`). */
export const SHEET_PLAY_MS = 600;

export function PlaySheet({
  gameId,
  onClose,
  children,
}: {
  gameId: string;
  onClose(): void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const art = useLivelyArt();
  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);
  // Once the photo lands, its cards shuffle (dice roll…), as a tile does under a mouse.
  const { bump } = art;
  useEffect(() => {
    const t = setTimeout(() => bump(gameId), SHEET_PLAY_MS);
    return () => clearTimeout(t);
  }, [bump, gameId]);
  const def = getGame(gameId);
  if (!def) return null;
  const light = LIGHT_ART.has(def.id);
  return (
    // Native <dialog>: showModal() gives the backdrop, focus trap and Esc for free.
    // A tap on the backdrop lands on the <dialog> itself, so close only then.
    <dialog
      ref={ref}
      aria-label={`Play ${def.name}`}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={() => {}}
      className="mx-auto mt-auto mb-0 w-full max-w-sm overflow-visible bg-transparent p-0 text-ink backdrop:bg-ink/45 motion-safe:animate-sheet-up"
    >
      <div className="overflow-hidden rounded-t-[2rem] bg-paper shadow-2xl">
        <header
          className={`relative flex items-end gap-4 px-5 pt-5 pb-4 ${GAME_BG[def.id] ?? ""} ${
            light ? "text-ink" : "text-paper"
          }`}
        >
          <div
            className="-mb-9 w-32 shrink-0 rounded-2xl bg-paper p-1 shadow-xl ring-1 ring-ink/10 motion-safe:animate-photo-drop"
            style={{ rotate: "-5deg" }}
            onPointerEnter={art.liven(def.id).onPointerEnter}
            data-sheet-photo=""
          >
            <GameArt gameId={def.id} small play={art.play(def.id)} className="h-24 rounded-xl" />
          </div>
          <div className="min-w-0 flex-1 pr-8 pb-1">
            <h2 className="font-display text-[1.75rem] font-black leading-[0.95] tracking-tight text-balance">
              {def.name}
            </h2>
            <p className={`mt-1.5 text-sm leading-snug ${light ? "text-ink/70" : "text-paper/80"}`}>
              {gameUi(def.id)?.blurb}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className={`absolute top-3 right-3 flex size-9 items-center justify-center rounded-full text-lg font-bold ${
              light ? "bg-ink/10 text-ink" : "bg-paper/15 text-paper"
            }`}
          >
            ✕
          </button>
        </header>

        <div className="flex flex-col gap-3 px-5 pt-11 pb-8">{children}</div>
      </div>
    </dialog>
  );
}

/**
 * One way to sit down. The row of seats shows the table you'll get: an initial per
 * person (yours first), a 🤖 per computer, or a dashed empty chair waiting for family.
 */
export function Choice({
  primary = false,
  title,
  note,
  seats,
  disabled,
  onClick,
}: {
  primary?: boolean;
  title: string;
  note: string;
  seats: string[];
  disabled: boolean;
  onClick(): void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`group flex items-center gap-3 rounded-3xl px-4 py-3.5 text-left transition active:scale-[0.98] disabled:opacity-50 ${
        primary ? "bg-ink text-paper shadow-lg" : "text-ink ring-2 ring-ink/12 hover:ring-ink/30"
      }`}
    >
      <span className="min-w-0 flex-1">
        <span className="block font-display text-xl font-black leading-tight">{title}</span>
        <span className={`block text-sm leading-snug ${primary ? "text-paper/65" : "text-ink/55"}`}>
          {note}
        </span>
      </span>
      <span className="flex shrink-0 gap-1" aria-hidden="true">
        {seats.map((s, i) => (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: seats are positional.
            key={i}
            className={`flex size-7 items-center justify-center rounded-full text-[0.8rem] font-black ${
              s === ""
                ? `border-2 border-dashed ${primary ? "border-paper/40" : "border-ink/25 bg-paper"}`
                : i === 0
                  ? "bg-sun text-ink"
                  : primary
                    ? "bg-paper/15"
                    : "bg-ink/8"
            }`}
          >
            {s === "🤖" ? s : s.slice(0, 1).toUpperCase()}
          </span>
        ))}
      </span>
    </button>
  );
}

const LEVELS: { level: BotLevelName; title: string; note: string }[] = [
  { level: "easy", title: "Easy", note: "Relaxed: good for learning" },
  { level: "medium", title: "Medium", note: "A fair game" },
  { level: "hard", title: "Hard", note: "They play to win" },
];

/** After "Solo play" / "Play now": how well should the computers play? Tapping one starts the game. */
export function LevelPicker({
  last,
  busy,
  onPick,
  onBack,
}: {
  /** The level picked last time, if any; Medium is suggested until then. */
  last: string | null;
  busy: boolean;
  onPick(level: BotLevelName): void;
  onBack(): void;
}) {
  return (
    <section className="flex flex-col gap-2.5" aria-label="Computer level">
      <div className="flex items-baseline justify-between">
        <h3 className="font-display text-xl font-black">How good should the computers be?</h3>
      </div>
      {LEVELS.map((l) => {
        const lit = (last ?? "medium") === l.level;
        return (
          <button
            type="button"
            key={l.level}
            disabled={busy}
            onClick={() => onPick(l.level)}
            className={`flex items-center justify-between gap-3 rounded-3xl px-4 py-3 text-left transition active:scale-[0.98] disabled:opacity-50 ${
              lit ? "bg-ink text-paper shadow-lg" : "ring-2 ring-ink/12 hover:ring-ink/30"
            }`}
            data-level={l.level}
          >
            <span>
              <span className="block font-display text-xl font-black leading-tight">{l.title}</span>
              <span className={`block text-sm ${lit ? "text-paper/65" : "text-ink/55"}`}>
                {l.note}
              </span>
            </span>
            {lit && (
              <span className="text-xs font-bold uppercase tracking-wide text-paper/60">
                {last ? "Last time" : "Suggested"}
              </span>
            )}
          </button>
        );
      })}
      <button
        type="button"
        onClick={onBack}
        className="self-start pt-1 text-sm font-semibold text-ink/55 underline"
      >
        ← Back
      </button>
    </section>
  );
}
