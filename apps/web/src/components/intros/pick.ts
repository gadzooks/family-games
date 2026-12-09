import type { RoomStatus } from "@fg/protocol";

// Which start-of-game show to put on, and when. Pure, so it's unit tested; the shows
// themselves live next door (card-intros.tsx, dice-intros.tsx, fun-intros.tsx).

/** What a game is played with, so a card game gets card tricks and a dice game dice. */
export type IntroKind = "cards" | "dice" | "board";

export const CARD_INTROS = ["riffle", "spread", "shell", "fountain", "tornado", "house"] as const;
export const DICE_INTROS = ["throw", "cup", "countdown"] as const;
/** Shows that suit any game; mixed into every pool. */
export const ANY_INTROS = ["rocket", "slots", "spotlight"] as const;
export type IntroId =
  | (typeof CARD_INTROS)[number]
  | (typeof DICE_INTROS)[number]
  | (typeof ANY_INTROS)[number];

export const INTRO_POOLS: Record<IntroKind, readonly IntroId[]> = {
  cards: [...CARD_INTROS, ...ANY_INTROS],
  dice: [...DICE_INTROS, ...ANY_INTROS],
  board: [...ANY_INTROS],
};

export const TAGLINES = [
  "Pune vs Seattle — let's go!",
  "No peeking!",
  "May the best cousin win",
  "Shuffle up and deal!",
  "Good luck, everyone!",
  "Winner picks the next game",
  "Chai and snacks ready?",
  "Loser makes the chai",
  "Play nice… mostly",
  "Here we go again!",
] as const;

/**
 * Only a game starting while we watch: the lobby (or a finished game) turning into a game
 * in play. `prev` is null for the first state after connecting, so a reload or late join
 * doesn't replay it, and a new round inside a game keeps `playing`, so rounds never do.
 */
export function isNewGameStart(prev: RoomStatus | null, next: RoomStatus): boolean {
  return (prev === "lobby" || prev === "over") && next === "playing";
}

/**
 * A small seeded random generator (mulberry32). Seeded from the room's `seq`, which every
 * phone gets the same, so the whole table sees the same show with the same flourishes.
 */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The show and tagline for a game that started at room change `seq`. */
export function pickIntro(kind: IntroKind, seq: number): { id: IntroId; tagline: string } {
  const random = seeded(seq);
  const pool = INTRO_POOLS[kind];
  const id = pool[Math.floor(random() * pool.length)] as IntroId;
  const tagline = TAGLINES[Math.floor(random() * TAGLINES.length)] as string;
  return { id, tagline };
}
