// Win streaks: how many games in a row the person on this phone has won, across every game
// and room (the family scores page has each signed-in person's streak from the server).
// Pure, so the rules of a streak are tested without a screen.

export interface Streak {
  /** Wins in a row, up to the last game finished. */
  count: number;
  /** The longest run there has been on this phone. */
  best: number;
}

export const NO_STREAK: Streak = { count: 0, best: 0 };

/** The streak after a game: a win adds one; anything else (a loss, a draw) ends it. */
export function afterGame(s: Streak, won: boolean): Streak {
  const count = won ? s.count + 1 : 0;
  return { count, best: Math.max(s.best, count) };
}

export interface StreakTier {
  /** Wins in a row it takes. */
  min: number;
  title: string;
  /** Shown big, flickering. */
  emoji: string;
  /** Tailwind classes: the card's glow, from warm to blazing. */
  glow: string;
}

/** Each step up a streak earns a bigger show. Two in a row is the first. */
export const STREAK_TIERS: readonly StreakTier[] = [
  { min: 2, title: "On a roll", emoji: "🔥", glow: "from-sun to-q-yellow" },
  { min: 3, title: "Hat-trick!", emoji: "🔥🔥", glow: "from-q-yellow to-q-red" },
  { min: 4, title: "On fire!", emoji: "🔥🔥🔥", glow: "from-q-red to-berry" },
  { min: 5, title: "Unstoppable!", emoji: "☄️", glow: "from-berry to-madder" },
  { min: 7, title: "Legendary!", emoji: "👑", glow: "from-sun via-berry to-lake" },
];

/** The tier a run of `count` wins has reached, or null below two. */
export function streakTier(count: number): StreakTier | null {
  return [...STREAK_TIERS].reverse().find((t) => count >= t.min) ?? null;
}
