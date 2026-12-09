import { type BotLevel, createTestCtx } from "@fg/engine";
import { describe, expect, it } from "vitest";
import { c5Bot, WINDOWS, windowCount } from "./bot";
import { type C5State, type Card, cellsFor, connectFive as game } from "./connect-five";

/** Play a whole game with bots only; every move must be legal. Returns the winning levels. */
function simulate(levels: BotLevel[], seed: number) {
  const ctx = createTestCtx(seed);
  const seats = levels.map((_, i) => `bot${i}`);
  let s: C5State = game.setup(seats, ctx);
  for (let step = 0; s.winner === null; step++) {
    if (step > 3000) throw new Error(`seed ${seed}: game did not end`);
    const p = game.activePlayers(s)[0] as string;
    const action = c5Bot(s, p, levels[seats.indexOf(p)] as BotLevel, ctx);
    if (!action) throw new Error(`${p} had no move`);
    const reason = game.validate(s, action, p);
    if (reason) throw new Error(`${p} ${JSON.stringify(action)}: ${reason}`);
    s = game.apply(s, action, p, ctx);
  }
  return (game.result(s).winners ?? []).map((w) => levels[seats.indexOf(w)] as BotLevel);
}

/** Share of 2-player games `a` wins against `b`, alternating who goes first. */
function headToHead(a: BotLevel, b: BotLevel, games: number) {
  let aWins = 0;
  for (let g = 0; g < games; g++) {
    const levels: BotLevel[] = g % 2 ? [b, a] : [a, b];
    if (simulate(levels, 900 + g)[0] === a) aWins++;
  }
  return aWins / games;
}

/** A 2-player position with chips (team per cell) and a's hand set by hand. */
function position(chips: Record<number, number>, hand: Card[]): C5State {
  const s = game.setup(["a", "b"], createTestCtx(3));
  const board = [...s.chips];
  for (const [cell, team] of Object.entries(chips)) board[Number(cell)] = team;
  return { ...s, chips: board, hands: { ...s.hands, a: hand } };
}
const own = (cells: number[], team: number) => Object.fromEntries(cells.map((c) => [c, team]));

describe("Connect 5 bots", () => {
  it("counts every 5-window on the board", () => {
    // Across and down: 10 rows × 6 starts each; diagonals: 6 × 6 each way.
    expect(WINDOWS).toHaveLength(10 * 6 * 2 + 6 * 6 * 2);
    const chips = Array(100).fill(null);
    chips[1] = 0;
    chips[2] = 1;
    expect(windowCount(chips, [], 0, [0, 1, 3, 4, 5])).toBe(2); // corner + chip
    expect(windowCount(chips, [], 0, [0, 1, 2, 3, 4])).toBe(-1); // blocked by team 1
  });

  it.each([
    [2, "easy"],
    [3, "medium"],
    [4, "hard"],
    [6, "hard"],
    [6, "medium"],
  ] as const)("%i %s bots always move legally and finish", (n, level) => {
    for (let seed = 1; seed <= 5; seed++) {
      expect(simulate(Array(n).fill(level), seed).length).toBe(n / (n % 3 === 0 ? 3 : 2));
    }
  });

  it("only acts on its own turn", () => {
    const s = game.setup(["a", "b"], createTestCtx(1));
    expect(c5Bot(s, "a", "hard", createTestCtx(1))).not.toBeNull();
    expect(c5Bot(s, "b", "hard", createTestCtx(1))).toBeNull();
  });

  it("swaps a dead card first", () => {
    const [x, y] = cellsFor("C5") as [number, number];
    const s = position({ [x]: 0, [y]: 1 }, ["C5", "H7"]);
    expect(c5Bot(s, "a", "medium", createTestCtx(1))).toEqual({ type: "swap", card: "C5" });
  });

  it("completes its own line and blocks an opponent's", () => {
    // Row 5: a has cells 51–54; the card for 55 completes it.
    const card = (cell: number) =>
      cellsFor(game.setup(["a", "b"], createTestCtx(1)).hands.a?.[0] ?? "")[0] ?? cell;
    void card;
    const row5 = [51, 52, 53, 54];
    const finish = [50, 55].map((c) => c);
    const s = position(own(row5, 0), ["DJ", "S2"]);
    for (const level of ["medium", "hard"] as const) {
      const move = c5Bot(s, "a", level, createTestCtx(1));
      expect(move?.type).toBe("play");
      expect(finish).toContain(move?.type === "play" ? move.cell : -1);
    }
    const threat = position(own(row5, 1), ["DJ", "S2"]);
    for (const level of ["medium", "hard"] as const) {
      const move = c5Bot(threat, "a", level, createTestCtx(1));
      expect(finish).toContain(move?.type === "play" ? move.cell : -1);
    }
  });

  it("uses a one-eyed Jack on an opponent one short of a line", () => {
    const s = position(own([61, 62, 63, 64], 1), ["SJ", "S2"]);
    // Both ends of the four are taken by a, so only a removal can help... or nothing at all.
    const blocked = { ...s, chips: s.chips.map((c, i) => (i === 60 || i === 65 ? 0 : c)) };
    const quiet = c5Bot(blocked, "a", "medium", createTestCtx(1));
    // Their four is already dead (blocked both ends), so medium keeps the Jack.
    expect(quiet?.type === "play" && quiet.card).toBe("S2");
    const open = c5Bot(s, "a", "hard", createTestCtx(1));
    expect(open).toMatchObject({ type: "play", card: "SJ" });
    expect([61, 62, 63, 64]).toContain(open?.type === "play" ? open.cell : -1);
  });

  it("hard beats medium beats easy head to head", () => {
    // The cards decide a lot in this game, so Hard's edge is small and needs many games.
    expect(headToHead("hard", "medium", 600)).toBeGreaterThan(0.52);
    expect(headToHead("medium", "easy", 100)).toBeGreaterThan(0.9);
  }, 30_000);
});
