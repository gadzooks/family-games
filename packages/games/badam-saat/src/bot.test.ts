import { type BotLevel, createTestCtx, type GameCtx, type PlayerId } from "@fg/engine";
import { describe, expect, it } from "vitest";
import {
  type BadamAction,
  type BadamState,
  badamSaat,
  type Card,
  emptyLanes,
  type Lanes,
} from "./badam-saat";
import { badamBot, provenHoldbacks } from "./bot";

/** Rounds per simulated match: the game itself goes on until someone taps End game. */
const ROUNDS = 7;

/** Play a whole match with bots only. Every bot move must be legal. */
function simulate(levels: BotLevel[], seed: number) {
  const ctx: GameCtx = createTestCtx(seed);
  const seats = levels.map((_, i) => `bot${i}`);
  let state = badamSaat.setup(seats, ctx);
  let calls = 0;
  for (let steps = 0; !badamSaat.result(state).over; steps++) {
    if (steps > 20_000) throw new Error("match did not end");
    if (state.phase === "roundOver" && state.roundScores.length >= ROUNDS) {
      state = badamSaat.apply(state, { type: "finish" }, seats[0] as PlayerId, ctx);
      continue;
    }
    const [p] = badamSaat.activePlayers(state) as [PlayerId];
    const action = badamBot(state, p, levels[seats.indexOf(p)] as BotLevel, ctx);
    if (!action) throw new Error(`${p} had no move in phase ${state.phase}`);
    const reason = badamSaat.validate(state, action, p);
    if (reason) throw new Error(`${p} ${JSON.stringify(action)}: ${reason}`);
    if (action.type === "call") calls++;
    state = badamSaat.apply(state, action, p, ctx);
  }
  const totals = badamSaat.result(state).scores as Record<string, number>;
  return { state, calls, totals: seats.map((s) => totals[s] as number) };
}

/** Average match total per level (lower is better), rotating seats. */
function tournament(levels: BotLevel[], matches: number): Record<BotLevel, number> {
  const sums: Record<string, number[]> = {};
  for (let g = 0; g < matches; g++) {
    const k = g % levels.length;
    const order = [...levels.slice(k), ...levels.slice(0, k)];
    const { totals } = simulate(order, 500 + g);
    order.forEach((lvl, i) => {
      sums[lvl] ??= [];
      sums[lvl].push(totals[i] as number);
    });
  }
  const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  return Object.fromEntries(Object.entries(sums).map(([k, v]) => [k, avg(v)])) as Record<
    BotLevel,
    number
  >;
}

describe("badam saat bot", () => {
  it.each(["easy", "medium", "hard"] as const)(
    "%s bots always move legally for 7 rounds",
    (lvl) => {
      for (let seed = 1; seed <= 10; seed++) {
        const { state } = simulate([lvl, lvl, lvl, lvl], seed);
        expect(state.phase).toBe("over");
        expect(state.roundScores).toHaveLength(ROUNDS);
      }
    },
    30_000,
  );

  it("plays mixed tables of 3 and 4", () => {
    expect(simulate(["easy", "hard", "medium"], 2).state.phase).toBe("over");
    expect(simulate(["hard", "hard", "easy", "medium"], 3).state.phase).toBe("over");
  });

  it("stronger levels finish with fewer points on average", () => {
    const avg = tournament(["easy", "medium", "hard"], 120);
    expect(avg.hard).toBeLessThan(avg.medium);
    expect(avg.medium).toBeLessThan(avg.easy);
    // 120 full games: ~2 s locally, but over 5 s on a slow CI runner.
  }, 30_000);

  it("hard bots hold back sometimes, and catch each other", () => {
    let calls = 0;
    for (let seed = 1; seed <= 20; seed++) calls += simulate(["hard", "hard", "hard"], seed).calls;
    expect(calls).toBeGreaterThan(0);
  });
});

describe("badam saat bot choices", () => {
  const ctx = createTestCtx(5);
  const [A, B, C] = ["asha", "bot", "kiran"];

  function position(hands: Card[][], lanes: Partial<Lanes>, turn: number): BadamState {
    const base = badamSaat.setup([A, B, C], ctx);
    return {
      ...base,
      hands: { [A]: hands[0] as Card[], [B]: hands[1] as Card[], [C]: hands[2] as Card[] },
      lanes: { ...emptyLanes(), H: { low: 7, high: 7 }, ...lanes },
      turn,
    };
  }
  const step = (s: BadamState, by: PlayerId, a: BadamAction) => badamSaat.apply(s, a, by, ctx);

  it("a hard bot calls someone who passed on a card and later played it", () => {
    // Asha opens with 7♥, then passes while 8♥ is playable, then plays it next time round.
    let s = position(
      [
        ["H7", "H8", "C2", "C3"],
        ["S2", "S3", "D2"],
        ["D3", "D4", "D5"],
      ],
      { H: null },
      0,
    );
    s = step(s, A, { type: "play", card: "H7" });
    s = step(s, B, { type: "pass" });
    s = step(s, C, { type: "pass" });
    s = step(s, A, { type: "pass" });
    s = step(s, B, { type: "pass" });
    s = step(s, C, { type: "pass" });
    s = step(s, A, { type: "play", card: "H8" });
    expect(provenHoldbacks(badamSaat.viewFor(s, B))).toEqual([{ target: A, card: "H8" }]);
    expect(badamBot(s, B, "hard", ctx)).toEqual({ type: "call", target: A, card: "H8" });
  });

  it("doesn't count it as proof if an unseen gift reached the player in between", () => {
    // Asha holds back both 8♥ and 7♠, then plays the 7♠. Kiran calls it (right), so the bot
    // and Kiran each give Asha a card. The bot can't see Kiran's gift — it might be 8♥.
    let s = position(
      [
        ["H7", "H8", "S7", "C2", "C3"],
        ["S2", "D2", "D4"],
        ["D3", "D5", "D6"],
      ],
      { H: null },
      0,
    );
    s = step(s, A, { type: "play", card: "H7" });
    s = step(s, B, { type: "pass" });
    s = step(s, C, { type: "pass" });
    s = step(s, A, { type: "pass" });
    s = step(s, B, { type: "pass" });
    s = step(s, C, { type: "pass" });
    s = step(s, A, { type: "play", card: "S7" });
    s = step(s, C, { type: "call", target: A, card: "S7" });
    s = step(s, B, { type: "give", card: "D2" });
    s = step(s, C, { type: "give", card: "D3" });
    s = step(s, B, { type: "pass" });
    s = step(s, C, { type: "pass" });
    s = step(s, A, { type: "play", card: "H8" });
    expect(provenHoldbacks(badamSaat.viewFor(s, B))).toEqual([]);
  });

  it("never peeks: the same public picture gives the same move", () => {
    const s = position(
      [
        ["H8", "C9"],
        ["H6", "D7", "S9", "SK"],
        ["S3", "CQ"],
      ],
      {},
      1,
    );
    const twisted: BadamState = {
      ...s,
      hands: { ...s.hands, [A]: ["C4", "D10"], [C]: ["S2", "HQ"] },
      holdbacks: { [A]: ["H8"], [B]: [], [C]: ["S3"] },
    };
    for (const lvl of ["easy", "medium", "hard"] as const) {
      expect(badamBot(twisted, B, lvl, createTestCtx(9))).toEqual(
        badamBot(s, B, lvl, createTestCtx(9)),
      );
    }
  });

  it("opens with 7♥, readies up, and gives its costliest card", () => {
    const opening = position([["C2"], ["H7", "SK"], ["D3"]], { H: null }, 1);
    expect(badamBot(opening, B, "hard", ctx)).toEqual({ type: "play", card: "H7" });
    let s = position(
      [
        ["H8", "C9"],
        ["HK", "D7", "D9"],
        ["S3", "CQ"],
      ],
      {},
      0,
    );
    for (const by of [A, B, C]) s = step(s, by, { type: "pass" });
    s = step(s, A, { type: "play", card: "H8" });
    s = step(s, C, { type: "call", target: A, card: "H8" });
    expect(badamBot(s, B, "medium", ctx)).toEqual({ type: "give", card: "HK" });
    const over = step(position([["H8"], ["HK"], ["CK"]], {}, 0), A, { type: "play", card: "H8" });
    expect(badamBot(over, B, "easy", ctx)).toEqual({ type: "ready" });
  });
});
