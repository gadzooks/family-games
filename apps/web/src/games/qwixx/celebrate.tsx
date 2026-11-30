import type { Color, QwixxState } from "@fg/game-qwixx";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { type GameEvent, gameEvents } from "./events";
import { ROW } from "./styles";

const SHOW_MS = 3500;

export interface Celebration {
  /** Changes with every new celebration, to restart the animations. */
  id: number;
  events: GameEvent[];
}

/** The events of the latest state change, cleared after a few seconds. */
export function useCelebration(state: QwixxState): Celebration | null {
  const prev = useRef(state);
  const nextId = useRef(0);
  const [celebration, setCelebration] = useState<Celebration | null>(null);

  useEffect(() => {
    const events = gameEvents(prev.current, state);
    prev.current = state;
    if (events.length) setCelebration({ id: ++nextId.current, events });
    // A rematch clears last game's banner.
    else if (state.phase === "roll" && !state.dice) setCelebration(null);
  }, [state]);

  useEffect(() => {
    if (!celebration) return;
    const t = setTimeout(() => setCelebration(null), SHOW_MS);
    return () => clearTimeout(t);
  }, [celebration]);

  return celebration;
}

const CONFETTI_COLORS = ["bg-q-red", "bg-q-yellow", "bg-q-green", "bg-q-blue", "bg-sun"];

function Confetti({ color }: { color?: Color }) {
  // UI-only randomness, fixed for the life of this burst.
  const [pieces] = useState(() =>
    Array.from({ length: 70 }, (_, id) => ({
      id,
      look: color ? ROW[color].bg : (CONFETTI_COLORS[id % CONFETTI_COLORS.length] as string),
      style: {
        left: `${Math.random() * 100}%`,
        animationDelay: `${Math.random() * 600}ms`,
        animationDuration: `${1600 + Math.random() * 1200}ms`,
        "--drift": `${Math.random() * 160 - 80}px`,
      } as CSSProperties,
    })),
  );
  return (
    <div
      className="pointer-events-none fixed inset-0 z-30 overflow-hidden motion-reduce:hidden"
      aria-hidden="true"
      data-confetti=""
    >
      {pieces.map((p) => (
        <span
          key={p.id}
          className={`absolute -top-4 h-3 w-2 animate-confetti rounded-sm ${p.look}`}
          style={p.style}
        />
      ))}
    </div>
  );
}

/** Confetti and a banner. Never blocks taps: the game carries on underneath. */
export function CelebrationOverlay({
  celebration,
  nameOf,
}: {
  celebration: Celebration;
  nameOf(id: string): string;
}) {
  const { events } = celebration;
  const names = (ids: string[]) => ids.map(nameOf).join(" & ");
  /** "You take" but "Ravi takes". */
  const verb = (ids: string[], plain: string) =>
    ids.length > 1 || nameOf(ids[0] ?? "") === "You" ? plain : `${plain}s`;
  const text = (e: GameEvent) => {
    switch (e.type) {
      case "lock":
        return `🔒 ${names(e.players)} locked ${e.color}!`;
      case "penalty":
        return `😬 ${names([e.player])} ${verb([e.player], "take")} a penalty`;
      case "win":
        return `🏆 ${names(e.winners)} ${verb(e.winners, "win")}!`;
    }
  };
  const won = events.some((e) => e.type === "win");
  const lock = events.find((e) => e.type === "lock");

  return (
    <>
      {(won || lock) && <Confetti color={won ? undefined : lock?.color} />}
      <div
        role="status"
        className="pointer-events-none fixed inset-x-0 top-1/3 z-30 flex flex-col items-center gap-2 px-4"
      >
        {events.map((e) => (
          <p
            key={text(e)}
            className={`motion-safe:animate-banner-pop rounded-2xl px-5 py-3 text-center font-display font-black text-white shadow-xl ${
              e.type === "lock"
                ? ROW[e.color].bg
                : e.type === "win"
                  ? "bg-ink text-2xl"
                  : "bg-berry"
            }`}
          >
            {text(e)}
          </p>
        ))}
      </div>
    </>
  );
}
