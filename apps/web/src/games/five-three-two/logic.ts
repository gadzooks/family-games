import {
  type Card,
  type FiveView,
  type LogEvent,
  leaders,
  type Play,
  type RoundResult,
  rankOf,
  type Suit,
  suggestTrump,
  suitOf,
} from "@fg/game-five-three-two";
import { rankLabel, SUIT_GLYPH } from "../shared/cards";

// Pure helpers for the 5-3-2 screen (kept out of the components so they can be tested).

/**
 * Where each player sits around the table from `me`'s point of view. Play goes to the
 * right, as at a real 5-3-2 table: the next player sits on your right, the one after on
 * your left.
 */
export function seatsAround(
  seats: readonly string[],
  me: string,
): { bottom: string; right: string; left: string } {
  const i = Math.max(0, seats.indexOf(me));
  const at = (k: number) => seats[(i + k) % seats.length] as string;
  return { bottom: at(0), right: at(1), left: at(2) };
}

/** The trick just finished, while the table waits for the next lead. */
export function lastTrick(view: FiveView): { plays: Play[]; winner: string } | null {
  if (view.trick.length > 0) return null;
  const last = view.log.at(-1);
  return last?.t === "trick" ? { plays: last.plays, winner: last.winner } : null;
}

/** The trick to show on the table: the one being played, else the one just won. */
export function tableTrick(view: FiveView): { plays: Play[]; winner: string | null } {
  const done = lastTrick(view);
  return done ?? { plays: view.trick, winner: null };
}

/**
 * Is the `i`th card of a trick a cut: a trump played on a trick led in another suit
 * (because that player had none of the led suit)?
 */
export function isCut(plays: readonly Play[], i: number, trump: Suit | null): boolean {
  const lead = plays[0];
  const play = plays[i];
  if (!trump || !lead || !play || i === 0) return false;
  return suitOf(play.card) === trump && suitOf(lead.card) !== trump;
}

/** How many pulls `taker` still has to make (this one included). */
export const pullsLeft = (view: FiveView, taker: string): number =>
  view.pull?.steps.filter((s) => s.taker === taker).length ?? 0;

/** Something worth a banner or animation between two snapshots. Cosmetic only. */
export type FiveEvent =
  | { type: "trick"; winner: string }
  | { type: "take"; taker: string; victim: string; card: Card | null }
  | { type: "round"; result: RoundResult }
  | { type: "win"; winners: string[] };

export function fiveEvents(prev: FiveView, next: FiveView): FiveEvent[] {
  // A new deal is a fresh start, not a series of events.
  if (prev.round !== next.round) return [];
  const events: FiveEvent[] = [];
  for (const e of next.log.slice(prev.log.length) as LogEvent[]) {
    if (e.t === "trick") events.push({ type: "trick", winner: e.winner });
    if (e.t === "take") {
      events.push({ type: "take", taker: e.taker, victim: e.victim, card: e.card });
    }
  }
  const result = next.lastRound;
  if (result && result.round !== prev.lastRound?.round) events.push({ type: "round", result });
  if (next.phase === "over" && prev.phase !== "over") {
    events.push({ type: "win", winners: leaders(next.totals) });
  }
  return events;
}

/** "+2", "0", "−1" — with a real minus sign, which reads better than a hyphen. */
export const signed = (n: number): string => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0");

/**
 * Why the suggested trump suit (`suggestTrump`) looks best: "♠ looks best: 3 cards, A K".
 * Honours are the J and up, highest first.
 */
export function trumpHint(hand: readonly Card[]): string {
  const suit = suggestTrump(hand);
  const mine = hand.filter((c) => suitOf(c) === suit);
  const honours = mine
    .filter((c) => rankOf(c) >= 11)
    .sort((a, b) => rankOf(b) - rankOf(a))
    .map(rankLabel);
  const count = `${mine.length} card${mine.length === 1 ? "" : "s"}`;
  return `${SUIT_GLYPH[suit]} looks best: ${[count, honours.join(" ")].filter(Boolean).join(", ")}`;
}
