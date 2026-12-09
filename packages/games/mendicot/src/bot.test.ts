import { type BotLevel, createTestCtx, type GameCtx, type PlayerId } from "@fg/engine";
import { describe, expect, it } from "vitest";
import { mendiBot } from "./bot";
import { mendicot as game, type MendiState } from "./mendicot";

const HANDS = 8;

/** Bots-only match: team 0 (seats 0 & 2) plays at `a`, team 1 at `b`. Every move must be legal. */
function simulate(a: BotLevel, b: BotLevel, seed: number) {
  const ctx: GameCtx = createTestCtx(seed);
  const seats = ["p0", "p1", "p2", "p3"];
  const level = (p: PlayerId) => (seats.indexOf(p) % 2 === 0 ? a : b);
  let state: MendiState = game.setup(seats, ctx);
  for (let steps = 0; !game.result(state).over; steps++) {
    if (steps > 10_000) throw new Error("match did not end");
    if (state.phase === "handOver" && state.results.length >= HANDS) {
      state = game.apply(state, { type: "finish" }, "p0", ctx);
      continue;
    }
    const [p] = game.activePlayers(state) as [PlayerId];
    const action = mendiBot(state, p, level(p), ctx);
    if (!action) throw new Error(`${p} had no move in phase ${state.phase}`);
    const reason = game.validate(state, action, p);
    if (reason) throw new Error(`${p} ${JSON.stringify(action)}: ${reason}`);
    state = game.apply(state, action, p, ctx);
  }
  // Tens caught per team, over all hands: a finer measure than hands won.
  const tens = [0, 1].map((t) => state.results.reduce((n, r) => n + (r.tens[t] ?? 0), 0));
  return tens as [number, number];
}

/** Share of all tens caught by the `a` team, alternating which team it sits in. */
function share(a: BotLevel, b: BotLevel, matches: number): number {
  let mine = 0;
  let all = 0;
  for (let g = 0; g < matches; g++) {
    const flip = g % 2 === 1;
    const [t0, t1] = flip ? simulate(b, a, 300 + g) : simulate(a, b, 300 + g);
    mine += flip ? t1 : t0;
    all += t0 + t1;
  }
  return mine / all;
}

describe("mendicot bot", () => {
  it.each(["easy", "medium", "hard"] as const)(
    "%s bots always move legally",
    (level) => {
      for (let seed = 1; seed <= 10; seed++) simulate(level, level, seed);
    },
    30_000,
  );

  it("only acts when the game is waiting on it", () => {
    const ctx = createTestCtx(4);
    const s = game.setup(["a", "b", "c", "d"], ctx);
    const waiting = game.activePlayers(s);
    for (const p of ["a", "b", "c", "d"]) {
      const move = mendiBot(s, p, "medium", ctx);
      if (waiting.includes(p)) expect(move?.type).toBe("trump");
      else expect(move).toBeNull();
    }
  });

  it("medium catches more tens than easy, and hard more than medium", () => {
    expect(share("medium", "easy", 60)).toBeGreaterThan(0.6);
    expect(share("hard", "medium", 60)).toBeGreaterThan(0.53);
    // Many full games: fast locally, but can pass 5 s on a slow CI runner.
  }, 30_000);
});
