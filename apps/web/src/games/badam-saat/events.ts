import { type BadamView, type Card, leaders, SUITS, type Suit } from "@fg/game-badam-saat";

/** Something worth animating between two snapshots. Purely cosmetic, derived on each device. */
export type BadamEvent =
  | { type: "play"; by: string; card: Card }
  | { type: "open"; suit: Suit }
  | { type: "complete"; suit: Suit }
  | { type: "call"; by: string; target: string; card: Card; correct: boolean }
  | { type: "out"; winner: string }
  | { type: "win"; winners: string[] };

export function badamEvents(prev: BadamView, next: BadamView): BadamEvent[] {
  // A new round wipes the table; that's a fresh deal, not a series of events.
  if (prev.round !== next.round) return [];
  const events: BadamEvent[] = [];
  for (const e of next.log.slice(prev.log.length)) {
    if (e.t === "play") events.push({ type: "play", by: e.by, card: e.card });
    if (e.t === "call") {
      const { by, target, card, correct } = e;
      events.push({ type: "call", by, target, card, correct });
    }
  }
  for (const suit of SUITS) {
    const was = prev.lanes[suit];
    const now = next.lanes[suit];
    if (now && !was) events.push({ type: "open", suit });
    const full = (l: typeof now) => !!l && l.low === 1 && l.high === 13;
    if (full(now) && !full(was)) events.push({ type: "complete", suit });
  }
  const finished = next.lastRound;
  if (finished && finished.round !== prev.lastRound?.round) {
    events.push({ type: "out", winner: finished.winner });
  }
  if (next.phase === "over" && prev.phase !== "over") {
    events.push({ type: "win", winners: leaders(next.totals) });
  }
  return events;
}
