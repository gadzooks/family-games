import {
  type Card,
  type HandResult,
  leadingTeams,
  type MendiView,
  type Play,
  type Suit,
  type Team,
  teamMembers,
  teamOf,
} from "@fg/game-mendicot";

// Pure helpers for the Mendicot screen (kept out of the components so they can be tested).

/** Hand order: trumps first (so they sit together), then the rest alternating colours. */
export function handSuits(trump: Suit | null): Suit[] {
  const base: Suit[] = ["S", "H", "C", "D"];
  return trump ? [trump, ...base.filter((s) => s !== trump)] : base;
}

export interface Around {
  bottom: string;
  right: string;
  top: string;
  left: string;
}

/**
 * Where everyone sits from `me`'s point of view: your partner across the table, and since
 * play goes to the right, the next player on your right and the one before you on your left.
 */
export function seatsAround(seats: readonly string[], me: string): Around {
  const i = Math.max(0, seats.indexOf(me));
  const at = (k: number) => seats[(i + k) % seats.length] as string;
  return { bottom: at(0), right: at(1), top: at(2), left: at(3) };
}

/** The trick to show: the one being played, else (between tricks) the one just won. */
export function tableTrick(view: MendiView): {
  plays: Play[];
  winner: string | null;
  took: number;
} {
  const last = view.log.at(-1);
  if (view.trick.length === 0 && last?.t === "trick") {
    return { plays: last.plays, winner: last.winner, took: last.took };
  }
  return { plays: view.trick, winner: null, took: 0 };
}

/** The team `me` is on, or team 0 for someone not seated (so the screen still has a side). */
export const myTeam = (view: MendiView, me: string): Team =>
  view.seats.includes(me) ? teamOf(view.seats, me) : 0;

/** "Us" / "Them" for players, else the team's names. */
export function teamName(
  view: MendiView,
  me: string,
  team: Team,
  nameOf: (id: string) => string,
): string {
  if (view.me) return team === myTeam(view, me) ? "Us" : "Them";
  return teamMembers(view.seats, team).map(nameOf).join(" & ");
}

/** Hands each team has won. */
export const handsWon = (results: readonly HandResult[], team: Team): number =>
  results.filter((r) => r.winner === team).length;

/** Something worth a banner between two snapshots. Cosmetic only. */
export type MendiEvent =
  /** `by` took the pile, with these tens in it. */
  | { type: "pile"; by: string; tricks: number; tens: Card[] }
  | { type: "hand"; result: HandResult }
  | { type: "win"; teams: Team[] };

export function mendiEvents(prev: MendiView, next: MendiView): MendiEvent[] {
  // A new deal is a fresh start, not a series of events.
  if (prev.hand !== next.hand) return [];
  const events: MendiEvent[] = [];
  for (const e of next.log.slice(prev.log.length)) {
    if (e.t !== "trick" || e.took === 0) continue;
    const team = teamOf(next.seats, e.winner);
    const tens = next.tens[team].filter((t) => !prev.tens[team].includes(t));
    events.push({ type: "pile", by: e.winner, tricks: e.took / 4, tens });
  }
  const result = next.results.at(-1);
  if (result && next.results.length > prev.results.length) events.push({ type: "hand", result });
  if (next.phase === "over" && prev.phase !== "over") {
    events.push({ type: "win", teams: leadingTeams(next) });
  }
  return events;
}
