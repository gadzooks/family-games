import { type BotLevel, createTestCtx, type GameCtx, type PlayerId } from "@fg/engine";
import { describe, expect, it } from "vitest";
import { qwixxBot } from "./bot";
import { type Dice, type QwixxAction, type QwixxState, qwixx, type Sheet } from "./qwixx";

/** Play a whole game with bots only. Every bot move must be legal. */
function simulate(levels: BotLevel[], seed: number): { state: QwixxState; scores: number[] } {
  const ctx: GameCtx = createTestCtx(seed);
  const seats = levels.map((_, i) => `bot${i}`);
  let state = qwixx.setup(seats, ctx);
  for (let steps = 0; !qwixx.result(state).over; steps++) {
    if (steps > 5000) throw new Error("game did not end");
    const [p] = qwixx.activePlayers(state);
    const i = seats.indexOf(p as PlayerId);
    const action = qwixxBot(state, p as PlayerId, levels[i] as BotLevel, ctx);
    if (!action) throw new Error(`${p} had no move in phase ${state.phase}`);
    const reason = qwixx.validate(state, action, p as PlayerId);
    if (reason) throw new Error(`${p} ${JSON.stringify(action)}: ${reason}`);
    state = qwixx.apply(state, action, p as PlayerId, ctx);
  }
  const scores = qwixx.result(state).scores as Record<string, number>;
  return { state, scores: seats.map((s) => scores[s] as number) };
}

/** Average score of each seat over many games, rotating who rolls first. */
function tournament(levels: BotLevel[], games: number): Record<BotLevel, number> {
  const totals: Record<string, number[]> = {};
  for (let g = 0; g < games; g++) {
    const k = g % levels.length;
    const order = [...levels.slice(k), ...levels.slice(0, k)];
    const { scores } = simulate(order, 1000 + g);
    order.forEach((lvl, i) => {
      totals[lvl] ??= [];
      totals[lvl].push(scores[i] as number);
    });
  }
  const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  return Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, avg(v)])) as Record<
    BotLevel,
    number
  >;
}

describe("qwixx bot", () => {
  it.each(["easy", "medium", "hard"] as const)("%s bots always move legally to the end", (lvl) => {
    for (let seed = 1; seed <= 20; seed++) {
      const { state } = simulate([lvl, lvl, lvl], seed);
      expect(state.phase).toBe("over");
    }
  });

  it("plays mixed tables of 2–5", () => {
    for (let n = 2; n <= 5; n++) {
      const levels = (["easy", "medium", "hard", "hard", "medium"] as const).slice(0, n);
      expect(simulate([...levels], n).state.phase).toBe("over");
    }
  });

  it("stronger levels score more on average", () => {
    const avg = tournament(["easy", "medium", "hard"], 150);
    expect(avg.hard).toBeGreaterThan(avg.medium);
    expect(avg.medium).toBeGreaterThan(avg.easy);
    // Many full games: fast locally, but can pass 5 s on a slow CI runner.
  }, 30_000);
});

describe("qwixx bot choices", () => {
  const ctx = createTestCtx(3);
  const [A, B] = ["asha", "bot"];

  /** Bot B is the roller; fixed dice in the color phase, after everyone passed white. */
  function colorPhase(dice: Dice, sheetB?: Partial<Sheet["rows"]>, penalties = 0): QwixxState {
    let s = qwixx.setup([B, A], ctx);
    s = qwixx.apply(s, { type: "roll" }, B, ctx);
    s = { ...s, dice };
    const sheet = s.sheets[B] as Sheet;
    s = {
      ...s,
      sheets: { ...s.sheets, [B]: { ...sheet, rows: { ...sheet.rows, ...sheetB }, penalties } },
    };
    for (const p of [A, B]) s = qwixx.apply(s, { type: "passWhite" }, p, ctx);
    return s;
  }

  it("rolls when it's its turn to roll", () => {
    const s = qwixx.setup([B, A], ctx);
    expect(qwixxBot(s, B, "hard", ctx)).toEqual({ type: "roll" });
    expect(qwixxBot(s, A, "hard", ctx)).toBeNull();
  });

  it.each(["medium", "hard"] as const)("%s takes a mark rather than a penalty", (lvl) => {
    // Only 12 (red/yellow far right) or 2 (green/blue far right, not lockable) are on offer:
    // red 6+6 = 12 is not allowed without 5 marks, so the bot must find a green/blue mark.
    const s = colorPhase({ w1: 6, w2: 6, red: 6, yellow: 6, green: 3, blue: 3 });
    const action = qwixxBot(s, B, lvl, ctx) as QwixxAction;
    expect(action.type).toBe("markColor");
  });

  it("hard locks a row late in the row", () => {
    // 6+6 locks red (6 marks already); 1+6 = 7 is behind the last mark.
    const s = colorPhase(
      { w1: 6, w2: 1, red: 6, yellow: 1, green: 1, blue: 1 },
      {
        red: [3, 5, 7, 8, 9, 10],
      },
    );
    expect(qwixxBot(s, B, "hard", ctx)).toEqual({ type: "markColor", color: "red", white: 0 });
  });

  it("hard skips a costly early white mark", () => {
    let s = qwixx.setup([A, B], ctx);
    s = qwixx.apply(s, { type: "roll" }, A, ctx);
    s = { ...s, dice: { w1: 6, w2: 5, red: 1, yellow: 1, green: 1, blue: 1 } }; // 11
    // 11 on red/yellow skips eight cells; on green/blue it's the 2nd cell (skips one 12).
    const action = qwixxBot(s, B, "hard", ctx) as QwixxAction;
    expect(action).not.toEqual({ type: "markWhite", color: "red" });
    expect(action).not.toEqual({ type: "markWhite", color: "yellow" });
  });
});
