import {
  BOARD,
  type C5Action,
  type C5Event,
  type C5View,
  type Card,
  isDead,
  isJack,
  isOneEyed,
  isTwoEyed,
  type Play,
  playsFor,
  type Team,
  teamMembers,
} from "@fg/game-connect-five";
import { cardLabel } from "../shared/cards";

// Pure helpers for the Connect 5 screen: what you could play, what a tap on a space means,
// how to say what just happened. No React here, so it's easy to test.

/** Team colours, as CSS colours (for chips and line strokes) and as Tailwind classes. */
export const TEAM_HUES = ["var(--color-lake)", "var(--color-berry)", "var(--color-leaf)"];
export const TEAM_BG = ["bg-lake", "bg-berry", "bg-leaf"];
export const TEAM_COLOURS = ["blue", "pink", "green"];

/** Every play you could make now (none when it isn't your turn or you aren't seated). */
export function myPlays(view: C5View): Play[] {
  if (view.myTeam === null || view.winner !== null || view.seats[view.turn] !== view.me) return [];
  return playsFor(view.chips, view.lines, view.myTeam, view.cards);
}

/** Your cards whose spaces are both taken. */
export const deadCards = (view: C5View): Card[] => [
  ...new Set(view.cards.filter((c) => isDead(view.chips, c))),
];

/** The dead card to swap this turn, if you may. */
export function swappable(view: C5View): Card | null {
  if (view.swapped || view.winner !== null || view.seats[view.turn] !== view.me) return null;
  return deadCards(view)[0] ?? null;
}

/** True when nothing can be played and the only move left is to pass. */
export const mustPass = (view: C5View): boolean =>
  view.seats[view.turn] === view.me &&
  view.winner === null &&
  myPlays(view).length === 0 &&
  swappable(view) === null;

/** The spaces `card` could go on (or chips it could lift) right now. */
export const targetsOf = (plays: readonly Play[], card: Card): number[] =>
  plays.filter((p) => p.card === card).map((p) => p.cell);

/**
 * What a tap on a space plays when no card is picked: the plain card that fits it, if
 * there's exactly one. Jacks are never played this way, they're too precious to spend by
 * accident.
 */
export function playForSpace(plays: readonly Play[], cell: number): Play | null {
  const plain = plays.filter((p) => p.cell === cell && !isJack(p.card));
  return plain.length === 1 ? (plain[0] as Play) : null;
}

/**
 * The one move Quick play makes for you: the only legal play, a dead-card swap when you
 * can't play anything else, or a pass when stuck. Otherwise null.
 */
export function quickMove(view: C5View): C5Action | null {
  const plays = myPlays(view);
  const [only] = plays;
  if (plays.length === 1 && only) return { type: "play", ...only };
  if (plays.length > 0) return null;
  const dead = swappable(view);
  if (dead) return { type: "swap", card: dead };
  return mustPass(view) ? { type: "pass" } : null;
}

/** The badge a card gets in the hand: Jacks say what they do, dead cards that they're dead. */
export function cardMark(view: C5View, card: Card): { glyph: string; label: string } | null {
  if (isTwoEyed(card)) return { glyph: "👀", label: "wild" };
  if (isOneEyed(card)) return { glyph: "👁", label: "removes a chip" };
  if (isDead(view.chips, card)) return { glyph: "✕", label: "dead" };
  return null;
}

/** "7♥", or "a free corner". */
export const spaceName = (cell: number): string => {
  const card = BOARD[cell];
  return card ? cardLabel(card) : "a free corner";
};

/** "You & Meera", "Ravi" — a team by its players. */
export function teamName(
  view: Pick<C5View, "seats" | "teams">,
  team: Team,
  nameOf: (id: string) => string,
): string {
  return teamMembers(view, team).map(nameOf).join(" & ");
}

/** "You win", "Ravi wins", "You & Meera win". */
export function winLine(
  view: Pick<C5View, "seats" | "teams">,
  team: Team,
  nameOf: (id: string) => string,
): string {
  const name = teamName(view, team, nameOf);
  const plural = teamMembers(view, team).length > 1 || name === "You";
  return `${name} win${plural ? "" : "s"}`;
}

/** One line about a logged event, for the action bar. */
export function describe(
  e: C5Event,
  view: Pick<C5View, "seats" | "teams">,
  nameOf: (id: string) => string,
): string {
  switch (e.t) {
    case "play":
      return isTwoEyed(e.card)
        ? `${nameOf(e.by)} played a wild Jack on ${spaceName(e.cell)}`
        : `${nameOf(e.by)} covered ${spaceName(e.cell)}`;
    case "remove":
      return `${nameOf(e.by)} lifted a chip off ${spaceName(e.cell)}`;
    case "swap":
      return `${nameOf(e.by)} swapped a dead ${cardLabel(e.card)}`;
    case "pass":
      return `${nameOf(e.by)} couldn't play`;
    case "line":
      return `A line for ${teamName(view, e.team, nameOf)}!`;
    case "reshuffle":
      return "The discards were shuffled into a new pile";
  }
}

/** Big moments between two snapshots: new lines and the win. */
export type C5Moment = { type: "line"; team: Team } | { type: "win"; team: Team };

export function c5Moments(prev: C5View, next: C5View): C5Moment[] {
  if (next.lines.length <= prev.lines.length && next.winner === prev.winner) return [];
  const out: C5Moment[] = next.lines
    .slice(prev.lines.length)
    .map((l) => ({ type: "line" as const, team: l.team }));
  if (next.winner !== null && prev.winner === null) out.push({ type: "win", team: next.winner });
  return out;
}

/** The space the last chip went on or came off, for a glow on the board. */
export function lastSpace(view: C5View): number | null {
  for (let i = view.log.length - 1; i >= 0; i--) {
    const e = view.log[i] as C5Event;
    if (e.t === "play" || e.t === "remove") return e.cell;
  }
  return null;
}
