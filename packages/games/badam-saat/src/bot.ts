// Computer players for Badam Saat. Pure: same inputs (and same ctx.random) → same move.
//
// Fair play: a bot only ever looks at viewFor(state, bot) — its own hand plus what is on
// the table and in the public log. It never sees other hands or the secret hold-backs, so
// its calls are deductions a sharp human could make too.

import type { BotLevel, GameCtx, PlayerId } from "@fg/engine";
import {
  alreadyCalled,
  type BadamAction,
  type BadamState,
  type BadamView,
  badamSaat,
  type Card,
  cardPoints,
  currentPlayer,
  DECK,
  emptyLanes,
  isPlayable,
  type Lanes,
  legalCards,
  makeCard,
  OPENER,
  rankOf,
  suitOf,
  withCard,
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
    case "give":
      return view.give?.waiting.includes(player) ? chooseGift(view, level, ctx) : null;
    case "play": {
      if (currentPlayer(view) !== player) return null;
      // Call before moving: the call is this step's action; the bot plays next step.
      const call = chooseCall(view, player, level);
      if (call) return call;
      return choosePlay(view, level, ctx);
    }
    case "over":
      return null;
  }
}

// ---------------------------------------------------------------------------
// Calls
// ---------------------------------------------------------------------------

/** Share of provable hold-backs each level notices (decided per suspect, not per turn). */
const CALL_PERCENT: Record<BotLevel, number> = { easy: 25, medium: 70, hard: 100 };

/**
 * (player, card) pairs the public log proves: the player passed while `card` was playable,
 * then later played it — and received no gift in between that could have been that card.
 * Cards only enter a hand through gifts, so they must have held it when they passed.
 */
export function provenHoldbacks(view: BadamView): { target: PlayerId; card: Card }[] {
  let lanes: Lanes = emptyLanes();
  /** Per player: cards that were playable at each of their passes so far. */
  const atPass = new Map<PlayerId, Set<Card>>();
  const out: { target: PlayerId; card: Card }[] = [];
  for (const e of view.log) {
    if (e.t === "pass") {
      // Anything playable now that this player might hold — i.e. not already on the table.
      const set = atPass.get(e.by) ?? new Set<Card>();
      for (const c of allPlayable(lanes)) set.add(c);
      atPass.set(e.by, set);
    } else if (e.t === "give") {
      // A gift of an unknown card (or of a suspect card) spoils the proof for that card.
      const set = atPass.get(e.to);
      if (!set) continue;
      if (e.card === null) set.clear();
      else set.delete(e.card);
    } else if (e.t === "play") {
      if (atPass.get(e.by)?.has(e.card)) out.push({ target: e.by, card: e.card });
      lanes = withCard(lanes, e.card);
    }
  }
  return out.filter(({ target, card }) => !alreadyCalled(view.log, target, card));
}

function chooseCall(view: BadamView, me: PlayerId, level: BotLevel): BadamAction | null {
  for (const { target, card } of provenHoldbacks(view)) {
    if (target === me) continue;
    if (hash(`${me}|${target}|${card}`) % 100 < CALL_PERCENT[level]) {
      return { type: "call", target, card };
    }
  }
  return null;
}

/** Small stable string hash, so each bot makes up its mind once per suspect. */
function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

// ---------------------------------------------------------------------------
// Playing and passing
// ---------------------------------------------------------------------------

const allPlayable = (lanes: Lanes): Card[] => DECK.filter((c) => isPlayable(lanes, c));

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

/** When a level is willing to pass while holding a playable card (risking a call). */
const HOLD: Record<BotLevel, { minHand: number; minBlocked: number; maxHeld: number } | null> = {
  easy: null,
  medium: { minHand: 9, minBlocked: 6, maxHeld: 1 },
  hard: { minHand: 6, minBlocked: 4, maxHeld: 2 },
};

function choosePlay(view: BadamView, level: BotLevel, ctx: GameCtx): BadamAction {
  if (!view.lanes.H) return { type: "play", card: OPENER };
  const legal = legalCards(view.lanes, view.hand);
  if (legal.length === 0) return { type: "pass" };
  if (level === "easy") {
    return { type: "play", card: legal[Math.floor(ctx.random() * legal.length)] as Card };
  }

  // Hold back when every option only helps the others: none leads to my own cards,
  // and even the least generous one would open several doors for everyone else.
  const hold = HOLD[level];
  // One pass records every playable card, so all of them count against the allowance.
  const allowance = hold ? hold.maxHeld - view.myHoldbacks.length : 0;
  if (hold && view.hand.length >= hold.minHand && legal.length <= allowance) {
    const reaches = legal.map((c) => reach(view, c));
    const allSelfless = reaches.every((r) => r.mine === 0);
    const leastHelp = Math.min(...reaches.map((r) => r.theirs));
    if (allSelfless && leastHelp >= hold.minBlocked) return { type: "pass" };
  }

  const best = [...legal].sort((a, b) => score(view, b, level) - score(view, a, level))[0];
  return { type: "play", card: best as Card };
}

// ---------------------------------------------------------------------------
// Gifts
// ---------------------------------------------------------------------------

function chooseGift(view: BadamView, level: BotLevel, ctx: GameCtx): BadamAction {
  const hand = view.hand;
  if (level === "easy")
    return { type: "give", card: hand[Math.floor(ctx.random() * hand.length)] as Card };
  // Give away the most expensive card. Hard also avoids anything the receiver could play
  // straight away (that would help them get rid of it again).
  const pool = level === "hard" ? hand.filter((c) => !isPlayable(view.lanes, c)) : [];
  const from = pool.length > 0 ? pool : hand;
  const worst = [...from].sort((a, b) => cardPoints(b) - cardPoints(a))[0];
  return { type: "give", card: worst as Card };
}
