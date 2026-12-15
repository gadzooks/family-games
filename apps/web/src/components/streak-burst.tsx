// The win-streak celebration: after the board's own end-of-game moment, a blazing card with
// the run so far and its title ("Hat-trick!", "Unstoppable!"), with fire-coloured confetti.
// A long run that ends gets a small, kind note instead. The home page shows the run so far.

import { useEffect, useState } from "react";
import type { StreakEvent } from "../hooks/use-streak";
import { savedStreak } from "../storage";
import { streakTier } from "../streak";
import { Confetti } from "./confetti";

/** Let the board's own win moment land first. */
export const STREAK_DELAY_MS = 1200;
const SHOW_MS = 4200;
const FIRE = ["bg-sun", "bg-q-yellow", "bg-q-red", "bg-berry"] as const;

export function StreakBurst({ event, onDone }: { event: StreakEvent; onDone(): void }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const show = setTimeout(() => setShown(true), STREAK_DELAY_MS);
    const done = setTimeout(onDone, STREAK_DELAY_MS + SHOW_MS);
    return () => {
      clearTimeout(show);
      clearTimeout(done);
    };
  }, [onDone]);
  if (!shown) return null;

  if (event.kind === "ended") {
    return (
      <div
        role="status"
        className="fixed inset-x-0 top-16 z-40 mx-auto w-fit rounded-full bg-ink px-4 py-2 font-semibold text-paper shadow-lg motion-safe:animate-banner-pop"
      >
        🧯 Your {event.was}-win streak is over. Best: {event.best}
      </div>
    );
  }

  const { count, best } = event.streak;
  const tier = streakTier(count);
  if (!tier) return null;
  return (
    <>
      <Confetti colors={FIRE} />
      <button
        type="button"
        onClick={onDone}
        aria-label={`${count} wins in a row: ${tier.title}`}
        className="fixed inset-0 z-40 flex items-center justify-center bg-ink/40 p-6"
      >
        <div
          role="status"
          className={`relative flex w-full max-w-xs flex-col items-center gap-1 overflow-hidden rounded-[2rem] bg-gradient-to-br ${tier.glow} px-6 py-7 text-center text-paper shadow-2xl motion-safe:animate-streak-in`}
          data-streak={count}
        >
          {/* A slow light sweep across the card. */}
          <span
            aria-hidden="true"
            className="gold-sweep absolute inset-0 opacity-60 motion-safe:animate-gold-sweep"
          />
          <span className="text-6xl motion-safe:animate-flame" aria-hidden="true">
            {tier.emoji}
          </span>
          <span className="font-display text-7xl font-black leading-none drop-shadow">{count}</span>
          <span className="text-sm font-bold uppercase tracking-[0.2em] text-paper/85">
            wins in a row
          </span>
          <span className="mt-2 font-display text-3xl font-black drop-shadow">{tier.title}</span>
          {count === best && count > 2 && (
            <span className="mt-1 rounded-full bg-ink/25 px-3 py-0.5 text-xs font-bold">
              ⭐ Your best ever
            </span>
          )}
          <span className="mt-3 text-xs text-paper/70">Tap to carry on</span>
        </div>
      </button>
    </>
  );
}

/** The win streak on this phone: hot while it runs, and the best run to chase. */
export function StreakChip() {
  const [{ count, best }] = useState(savedStreak);
  const tier = streakTier(count);
  if (best < 2) return null;
  return (
    <p
      className={`mx-auto mt-3 w-fit rounded-full px-4 py-1.5 text-sm font-bold shadow-sm ${
        tier
          ? `bg-gradient-to-r ${tier.glow} text-paper`
          : "bg-white text-ink/60 ring-1 ring-ink/10"
      }`}
      data-streak-chip={count}
    >
      {tier ? (
        <>
          <span className="inline-block motion-safe:animate-flame">{tier.emoji}</span> {count} wins
          in a row · {tier.title}
        </>
      ) : (
        <>🔥 Best streak: {best} wins. Beat it!</>
      )}
    </p>
  );
}
