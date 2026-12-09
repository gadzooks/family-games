import { type BotLevel, createTestCtx } from "@fg/engine";
import { describe, expect, it } from "vitest";
import { danger, hitChance, sariBot } from "./bot";
import { saripat as game, HOME, OFF, type SariOptions, type SariState } from "./saripat";

/** Play a whole game with bots only; every move must be legal. Returns the winners. */
function simulate(levels: BotLevel[], seed: number, options: Partial<SariOptions> = {}) {
  const ctx = createTestCtx(seed);
  const seats = levels.map((_, i) => `bot${i}`);
  let s: SariState = game.setup(seats, ctx, {
    quickStart: true,
    mustCapture: false,
    partners: false,
    ...options,
  });
  for (let step = 0; s.phase !== "over"; step++) {
    if (step > 50_000) throw new Error(`seed ${seed}: game did not end`);
    const p = s.seats[s.turn] as string;
    const action = sariBot(s, p, levels[seats.indexOf(p)] as BotLevel, ctx);
    if (!action) throw new Error(`${p} had no move in phase ${s.phase}`);
    const reason = game.validate(s, action, p);
    if (reason) throw new Error(`${p} ${JSON.stringify(action)}: ${reason}`);
    s = game.apply(s, action, p, ctx);
  }
  return s.winners.map((w) => levels[seats.indexOf(w)] as BotLevel);
}

/** Share of 2-player games each level wins, alternating who goes first. */
function headToHead(a: BotLevel, b: BotLevel, games: number) {
  let aWins = 0;
  for (let g = 0; g < games; g++) {
    const levels: BotLevel[] = g % 2 ? [b, a] : [a, b];
    if (simulate(levels, 500 + g)[0] === a) aWins++;
  }
  return aWins / games;
}

describe("Saripat bots", () => {
  it.each([
    ["easy", {}],
    ["medium", { mustCapture: true }],
    ["hard", { quickStart: false }],
    ["hard", { partners: true }],
  ] as const)("%s bots always move legally and finish (%o)", (level, options) => {
    const n = "partners" in options ? 4 : 3;
    for (let seed = 1; seed <= 6; seed++) {
      const winners = simulate(Array(n).fill(level), seed, options);
      expect(winners.length).toBe("partners" in options ? 2 : 1);
    }
  });

  it("only acts on its own turn", () => {
    const s = game.setup(["a", "b"], createTestCtx(1));
    expect(sariBot(s, "a", "hard", createTestCtx(1))).toEqual({ type: "roll" });
    expect(sariBot(s, "b", "hard", createTestCtx(1))).toBeNull();
  });

  it("knows the odds of being hit", () => {
    expect(hitChance(1)).toBeCloseTo(11 / 36);
    expect(hitChance(6)).toBeCloseTo(16 / 36); // a 6 on either die, or 1+5, 2+4, 3+3…
    expect(hitChance(12)).toBeCloseTo(1 / 36);
    expect(hitChance(13)).toBe(0);
    // b (arm 2) two squares behind loop 14 is a real threat; a safe square is never.
    const s = game.setup(["a", "b"], createTestCtx(1));
    const tokens = {
      ...s.tokens,
      b: [{ at: 37, captured: false }, ...(s.tokens.b ?? []).slice(1)],
    };
    expect(danger({ ...s, tokens }, "a", 14)).toBeCloseTo(hitChance(2));
    expect(danger({ ...s, tokens }, "a", 12)).toBe(0);
  });

  it("hard takes a capture over a plain move", () => {
    const s0 = game.setup(["a", "b"], createTestCtx(1));
    const s: SariState = {
      ...s0,
      phase: "move",
      dice: [2, 1],
      tokens: {
        a: [
          { at: 3, captured: false },
          { at: 40, captured: false },
          ...(s0.tokens.a ?? []).slice(2),
        ],
        b: [
          { at: 39, captured: false },
          { at: HOME, captured: false },
          { at: OFF, captured: false },
          { at: OFF, captured: false },
        ],
      },
    };
    expect(sariBot(s, "a", "hard", createTestCtx(1))).toEqual({
      type: "move",
      owner: "a",
      token: 0,
      die: 0,
    });
  });

  it("hard beats medium beats easy head to head", () => {
    const hm = headToHead("hard", "medium", 200);
    const me = headToHead("medium", "easy", 200);
    expect(hm).toBeGreaterThan(0.55);
    expect(me).toBeGreaterThan(0.55);
    // Many full games: fast locally, but can pass 5 s on a slow CI runner.
  }, 30_000);
});
