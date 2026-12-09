import { createTestCtx } from "@fg/engine";
import { type C5State, type Card, cellsFor, connectFive as game } from "@fg/game-connect-five";
import { describe, expect, it } from "vitest";
import {
  c5Moments,
  cardMark,
  describe as describeEvent,
  lastSpace,
  mustPass,
  myPlays,
  playForSpace,
  quickMove,
  swappable,
  targetsOf,
  winLine,
} from "./logic";

const ctx = createTestCtx(5);
function position(hand: Card[], chips: Record<number, number> = {}, players = ["a", "b"]) {
  const s = game.setup(players, ctx);
  const board = [...s.chips];
  for (const [c, t] of Object.entries(chips)) board[Number(c)] = t;
  const state: C5State = { ...s, chips: board, hands: { ...s.hands, a: hand } };
  return { state, view: game.viewFor(state, "a") };
}
const names: Record<string, string> = { a: "You", b: "Ravi", c: "Meera", d: "Dev" };
const nameOf = (id: string) => names[id] ?? id;

describe("Connect 5 screen logic", () => {
  const [x, y] = cellsFor("H7") as [number, number];

  it("lists plays only on your turn", () => {
    const { state, view } = position(["H7"]);
    expect(targetsOf(myPlays(view), "H7").sort()).toEqual([x, y].sort());
    expect(myPlays(game.viewFor(state, "b"))).toEqual([]);
  });

  it("a tap on a space plays the one plain card that fits it", () => {
    const { view } = position(["H7", "DJ"]);
    expect(playForSpace(myPlays(view), x)).toEqual({ card: "H7", cell: x });
    // Only the wild Jack fits this space: it's never spent by a stray tap.
    const other = cellsFor("S2")[0] as number;
    expect(playForSpace(myPlays(view), other)).toBeNull();
  });

  it("marks Jacks and dead cards", () => {
    const { view } = position(
      ["C5", "DJ", "SJ"],
      Object.fromEntries(cellsFor("C5").map((c) => [c, 1])),
    );
    expect(cardMark(view, "DJ")?.label).toBe("wild");
    expect(cardMark(view, "SJ")?.label).toBe("removes a chip");
    expect(cardMark(view, "C5")?.label).toBe("dead");
    expect(cardMark(view, "H7")).toBeNull();
  });

  it("swaps a dead card, passes when stuck, and plays the only move in Quick play", () => {
    const deadChips = Object.fromEntries(cellsFor("C5").map((c) => [c, 1]));
    const dead = position(["C5"], deadChips);
    expect(swappable(dead.view)).toBe("C5");
    expect(quickMove(dead.view)).toEqual({ type: "swap", card: "C5" });
    const stuck = game.viewFor({ ...dead.state, swapped: true }, "a");
    expect(mustPass(stuck)).toBe(true);
    expect(quickMove(stuck)).toEqual({ type: "pass" });
    const one = position(["H7"], { [x]: 1 });
    expect(quickMove(one.view)).toEqual({ type: "play", card: "H7", cell: y });
    expect(quickMove(position(["H7"]).view)).toBeNull(); // two spaces: your choice
  });

  it("says what happened and spots lines and the win", () => {
    const { state, view } = position(["DJ"], { 41: 0, 42: 0, 43: 0, 44: 0 });
    const next = game.apply(state, { type: "play", card: "DJ", cell: 45 }, "a", ctx);
    const after = game.viewFor(next, "a");
    expect(lastSpace(after)).toBe(45);
    expect(describeEvent(after.log.at(-1) as never, after, nameOf)).toBe("A line for You!");
    expect(c5Moments(view, after)).toEqual([{ type: "line", team: 0 }]);
    expect(winLine(after, 0, nameOf)).toBe("You win");
    expect(winLine(after, 1, nameOf)).toBe("Ravi wins");
    const teams = position([], {}, ["a", "b", "c", "d"]).view;
    expect(winLine(teams, 0, nameOf)).toBe("You & Meera win");
  });
});
