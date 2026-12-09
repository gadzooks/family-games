import type { BotLevel, GameCtx, PlayerId } from "@fg/engine";
import {
  armOf,
  currentPlayer,
  HOME,
  isSafe,
  LOOP,
  legalMoves,
  loopIndex,
  OFF,
  partnerOf,
  type SariAction,
  type SariMove,
  type SariState,
} from "./saripat";

// Computer players for Saripat. Nothing is hidden, so they see what everyone sees.
//   easy:   any legal move.
//   medium: capture if it can, else bring a token in, else reach safety or home,
//           else move the token that's furthest behind.
//   hard:   scores every move: progress, captures (worth the victim's lost progress),
//           and the risk of ending where an opponent's next roll could land.

/** Chance that a roll of two dice lets one die, or both added up, cover exactly `d`. */
export function hitChance(d: number): number {
  if (d < 1 || d > 12) return 0;
  let ways = 0;
  for (let a = 1; a <= 6; a++) {
    for (let b = 1; b <= 6; b++) if (a === d || b === d || a + b === d) ways++;
  }
  return ways / 36;
}

const isEnemy = (s: SariState, me: PlayerId, other: PlayerId) =>
  other !== me && partnerOf(s, me) !== other;

/**
 * How likely a token of `me` sitting on loop square `loopI` is to be captured before
 * `me` moves again (roughly: each enemy's chance to hit it, added up, capped at 1).
 */
export function danger(s: SariState, me: PlayerId, loopI: number): number {
  if (isSafe(loopI)) return 0;
  let risk = 0;
  for (const other of s.seats) {
    if (!isEnemy(s, me, other)) continue;
    const arm = armOf(s, other);
    for (const t of s.tokens[other] ?? []) {
      if (t.at === OFF) {
        // A token coming in lands on its entry square.
        if (loopIndex(arm, 0) === loopI) risk += s.options.quickStart ? 11 / 36 : 1 / 36;
        continue;
      }
      if (t.at >= LOOP) continue; // in its home column: can't reach the loop
      const d = (loopI - loopIndex(arm, t.at) + LOOP) % LOOP;
      // It only passes our square if it isn't turning off for home before it.
      const turnsHome = (!s.options.mustCapture || t.captured) && t.at + d > LOOP - 1;
      if (!turnsHome) risk += hitChance(d);
    }
  }
  return Math.min(1, risk);
}

/** Where a move leaves the token, as a loop square (null once it's off the loop). */
const landing = (s: SariState, m: SariMove) =>
  m.to < LOOP ? loopIndex(armOf(s, m.owner), m.to) : null;

/** Tokens of other teams the move would capture, and how far along they were. */
function captures(s: SariState, m: SariMove): number[] {
  const at = landing(s, m);
  if (at === null || isSafe(at)) return [];
  const lost: number[] = [];
  for (const other of s.seats) {
    if (!isEnemy(s, m.owner, other)) continue;
    for (const t of s.tokens[other] ?? []) {
      if (t.at >= 0 && t.at < LOOP && loopIndex(armOf(s, other), t.at) === at) lost.push(t.at);
    }
  }
  return lost;
}

/** Hard's score for a move: higher is better. */
function score(s: SariState, m: SariMove): number {
  const before = s.tokens[m.owner]?.[m.token];
  if (!before) return -Infinity;
  const from = before.at;
  const entering = from === OFF;
  // Progress counts steps; going round again under "Must capture" isn't progress.
  const gain = entering ? 0 : m.to >= from ? m.to - from : m.to + LOOP - from;
  let v = gain;
  if (entering) v += 25; // a new token on the board is worth a lot
  const victims = captures(s, m);
  v += victims.reduce((n, at) => n + 15 + at, 0);
  if (m.to === HOME) v += 30;
  else if (m.to >= LOOP) v += 12; // safe in the home column

  // Risk where we end up, against the risk we leave behind.
  const exposure = (step: number) => (step >= 0 && step < LOOP ? 10 + step : 0);
  const end = landing(s, m);
  if (end !== null) v -= danger(s, m.owner, end) * exposure(m.to);
  if (!entering && from < LOOP) {
    v += danger(s, m.owner, loopIndex(armOf(s, m.owner), from)) * exposure(from);
  }
  return v;
}

function mediumPick(s: SariState, moves: SariMove[]): SariMove {
  const capture = moves.find((m) => captures(s, m).length > 0);
  if (capture) return capture;
  const enter = moves.find((m) => s.tokens[m.owner]?.[m.token]?.at === OFF);
  if (enter) return enter;
  const safe = moves.find((m) => {
    const end = landing(s, m);
    return end === null || isSafe(end);
  });
  if (safe) return safe;
  // Bring up the token furthest behind.
  return [...moves].sort(
    (a, b) => (s.tokens[a.owner]?.[a.token]?.at ?? 0) - (s.tokens[b.owner]?.[b.token]?.at ?? 0),
  )[0] as SariMove;
}

/** The bot's move now, or null if it isn't its turn. */
export function sariBot(
  s: SariState,
  player: PlayerId,
  level: BotLevel,
  ctx: GameCtx,
): SariAction | null {
  if (s.phase === "over" || currentPlayer(s) !== player) return null;
  if (s.phase === "roll") return { type: "roll" };
  const moves = legalMoves(s);
  if (moves.length === 0) return null;
  let m: SariMove;
  if (level === "easy") m = moves[Math.floor(ctx.random() * moves.length)] as SariMove;
  else if (level === "medium") m = mediumPick(s, moves);
  else m = [...moves].sort((a, b) => score(s, b) - score(s, a))[0] as SariMove;
  return { type: "move", owner: m.owner, token: m.token, die: m.die };
}
