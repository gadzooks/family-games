import { type BotLevel, createTestCtx, type GameCtx, type PlayerId } from "@fg/engine";
import { describe, expect, it } from "vitest";
import { fiveBot, suggestTrump } from "./bot";
import { type FiveState, fiveThreeTwo as game } from "./five-three-two";

/** A multiple of 3, so every seat holds each role (5, 3, 2) equally often. */
const ROUNDS = 6;

/** Play a whole match with bots only. Every bot move must be legal. */
function simulate(levels: BotLevel[], seed: number) {
  const ctx: GameCtx = createTestCtx(seed);
  const seats = levels.map((_, i) => `bot${i}`);
  let state: FiveState = game.setup(seats, ctx);
  let pulls = 0;
  for (let steps = 0; !game.result(state).over; steps++) {
    if (steps > 5_000) throw new Error("match did not end");
    if (state.phase === "roundOver" && state.roundScores.length >= ROUNDS) {
      state = game.apply(state, { type: "finish" }, seats[0] as PlayerId, ctx);
      continue;
    }
    const [p] = game.activePlayers(state) as [PlayerId];
    const action = fiveBot(state, p, levels[seats.indexOf(p)] as BotLevel, ctx);
    if (!action) throw new Error(`${p} had no move in phase ${state.phase}`);
    const reason = game.validate(state, action, p);
    if (reason) throw new Error(`${p} ${JSON.stringify(action)}: ${reason}`);
    if (action.type === "take") pulls++;
    state = game.apply(state, action, p, ctx);
  }
  const totals = game.result(state).scores as Record<string, number>;
  return { pulls, totals: seats.map((s) => totals[s] as number) };
}

/** Average match total per level (higher is better), rotating seats. */
function tournament(levels: BotLevel[], matches: number): Record<string, number> {
  const sums: Record<string, number[]> = {};
  for (let g = 0; g < matches; g++) {
    const k = g % levels.length;
    const order = [...levels.slice(k), ...levels.slice(0, k)];
    const { totals } = simulate(order, 900 + g);
    order.forEach((lvl, i) => {
      sums[lvl] ??= [];
      sums[lvl].push(totals[i] as number);
    });
  }
  const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  return Object.fromEntries(Object.entries(sums).map(([k, v]) => [k, avg(v)]));
}

describe("suggestTrump", () => {
  it("picks the longest suit when the honours are even", () => {
    expect(suggestTrump(["H8", "H9", "H10", "SJ", "D8"])).toBe("H");
  });

  it("prefers A K to three small cards", () => {
    expect(suggestTrump(["SA", "SK", "H8", "H9", "H10"])).toBe("S");
  });

  it("prefers three small cards to an ace and a small one", () => {
    expect(suggestTrump(["SA", "S9", "H8", "H9", "H10"])).toBe("H");
  });

  it("on equal suits, the higher honours win", () => {
    expect(suggestTrump(["CQ", "C8", "DK", "D8", "H9"])).toBe("D");
  });
});

describe("5-3-2 bot", () => {
  it.each([
    ["easy", 15],
    ["medium", 15],
    ["hard", 4], // looking ahead is slower; fewer matches still cover every phase
  ] as const)(
    "%s bots always move legally",
    (level, matches) => {
      let pulls = 0;
      for (let seed = 1; seed <= matches; seed++) {
        pulls += simulate([level, level, level], seed).pulls;
      }
      // Pulls happen in nearly every round after the first.
      expect(pulls).toBeGreaterThan(matches);
    },
    30_000,
  );

  it("only acts when the game is waiting on it", () => {
    const ctx = createTestCtx(3);
    const s = game.setup(["a", "b", "c"], ctx);
    const waiting = game.activePlayers(s);
    for (const p of ["a", "b", "c"]) {
      const move = fiveBot(s, p, "hard", ctx);
      if (waiting.includes(p)) expect(move?.type).toBe("trump");
      else expect(move).toBeNull();
    }
  });

  it("hard, looking ahead, clearly beats two mediums", () => {
    // Over 240 matches: hard +3.2 a match, medium −1.6 (the old card-counting hard: +0.8).
    const avg = tournament(["medium", "medium", "hard"], 30);
    expect(avg.hard).toBeGreaterThan((avg.medium as number) + 2);
  }, 60_000);

  it("hard beats medium beats easy on average", () => {
    const avg = tournament(["easy", "medium", "hard"], 45);
    expect(avg.hard).toBeGreaterThan(avg.medium as number);
    expect(avg.medium).toBeGreaterThan(avg.easy as number);
  }, 30_000);
});
