import { type CSSProperties, type ReactNode, useEffect, useState } from "react";
import type { Card } from "../../games/shared/cards";

/** Props of every show: the seed makes its random flourishes the same on every phone. */
export interface IntroProps {
  seed: number;
}

/**
 * How much slower than first written the shows run. Every time in a show (CSS durations and
 * delays, stepped timers, dice) is written at the original pace and goes through `ms`, so
 * this one number speeds them all up or slows them all down together.
 */
const PACE = 1.5;
/** A show time, written at the original pace, at today's pace. */
export const ms = (n: number) => Math.round(n * PACE);

/** When the game's name pops in; each show does its thing before this. */
export const TITLE_AT_MS = ms(2000);
/** How long the whole overlay stays up. */
export const SHOW_MS = ms(3400);

/** Card size, matching the hand's CardFace. */
export const CARD = "h-[4.75rem] w-[3.25rem] rounded-lg";

/** Inline styles with CSS variables (React's CSSProperties doesn't know `--x`). */
export const vars = (style: Record<string, string | number>) => style as CSSProperties;

const SUITS = ["S", "H", "D", "C"] as const;
const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"] as const;
/** A card picked by `random`. */
export const someCard = (random: () => number): Card =>
  `${SUITS[Math.floor(random() * 4)]}${RANKS[Math.floor(random() * 13)]}`;

/** A number between `lo` and `hi`. */
export const between = (random: () => number, lo: number, hi: number) => lo + random() * (hi - lo);

/**
 * Steps of a show driven from code rather than CSS: returns how many of `times` (ms after
 * mounting) have passed. Used where state has to change, like a die landing on 3, 2, 1.
 */
export function useStep(times: readonly number[]): number {
  const [step, setStep] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the times are fixed per show.
  useEffect(() => {
    const timers = times.map((ms, i) => setTimeout(() => setStep(i + 1), ms));
    return () => timers.forEach(clearTimeout);
  }, []);
  return step;
}

/** Big words that slam down like a rubber stamp, `atMs` (already paced) into the show. */
export function Stamp({
  atMs,
  children,
  className = "",
}: {
  atMs: number;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`absolute inset-x-0 top-1/2 -translate-y-1/2 text-center font-display text-5xl font-black text-sun drop-shadow-[0_3px_0_rgb(0_0_0/0.45)] ${className}`}
      style={{
        animation: `intro-stamp ${ms(380)}ms ${atMs}ms cubic-bezier(0.3, 1.5, 0.5, 1) both`,
      }}
    >
      {children}
    </span>
  );
}
