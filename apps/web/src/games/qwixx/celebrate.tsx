import type { QwixxState } from "@fg/game-qwixx";
import { useEffect, useRef, useState } from "react";
import { Confetti } from "../../components/confetti";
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
      {(won || lock) && <Confetti colors={lock && !won ? [ROW[lock.color].bg] : CONFETTI_COLORS} />}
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
