// Computer players for Badam Saat. Pure: same inputs (and same ctx.random) → same move.
//
// Fair play: a bot only ever looks at viewFor(state, bot) — its own hand plus what is on
// the table and in the public log. It never sees other hands.

import type { BotLevel, GameCtx, PlayerId } from "@fg/engine";
import {
  type BadamAction,
  type BadamState,
  type BadamView,
  badamSaat,
  type Card,
  cardPoints,
  currentPlayer,
  legalCards,
  makeCard,
  OPENER,
  rankOf,
  suitOf,
} from "./badam-saat";

export function badamBot(
  state: BadamState,
  player: PlayerId,
  level: BotLevel,
  ctx: GameCtx,
): BadamAction | null {
  const view = badamSaat.viewFor(state, player);
  if (view.me === null) return null;
  switch (view.phase) {
    case "roundOver":
      return view.ready.includes(player) ? null : { type: "ready" };
    case "play":
      return currentPlayer(view) === player ? choosePlay(view, level, ctx) : null;
    case "over":
      return null;
  }
}

// ---------------------------------------------------------------------------
// Playing (a bot passes only when nothing fits, like everyone else)
// ---------------------------------------------------------------------------

/**
 * What playing `card` opens up, in the direction(s) it extends: how many of those later
 * cards are mine (good — I can follow up) and how many are someone else's (helping them).
 */
function reach(view: BadamView, card: Card): { mine: number; theirs: number } {
  const suit = suitOf(card);
  const rank = rankOf(card);
  const ranks =
    rank === 7
      ? [1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12, 13]
      : rank > 7
        ? Array.from({ length: 13 - rank }, (_, i) => rank + 1 + i)
        : Array.from({ length: rank - 1 }, (_, i) => i + 1);
  let mine = 0;
  let theirs = 0;
  for (const r of ranks) {
    const c = makeCard(suit, r);
    if (view.hand.includes(c)) mine++;
    else if (!view.playedBy[c]) theirs++;
  }
  return { mine, theirs };
}

/** How each level weighs a card: dumping points, following up myself, opening doors for others. */
function score(view: BadamView, card: Card, level: BotLevel): number {
  const { mine, theirs } = reach(view, card);
  if (level === "medium") return cardPoints(card) + 2 * mine;
  return cardPoints(card) + 3 * mine - 0.8 * theirs;
}

function choosePlay(view: BadamView, level: BotLevel, ctx: GameCtx): BadamAction {
  if (!view.lanes.H) return { type: "play", card: OPENER };
  const legal = legalCards(view.lanes, view.hand);
  if (legal.length === 0) return { type: "pass" };
  if (level === "easy") {
    return { type: "play", card: legal[Math.floor(ctx.random() * legal.length)] as Card };
  }

  const best = [...legal].sort((a, b) => score(view, b, level) - score(view, a, level))[0];
  return { type: "play", card: best as Card };
}
