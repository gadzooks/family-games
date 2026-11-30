import { type QwixxState, qwixx } from "@fg/game-qwixx";
import { describe, expect, it } from "vitest";
import { gameEvents } from "./events";

const start = qwixx.setup(["a", "b"], { random: () => 0.5, now: 0 });
const sheetA = start.sheets.a as NonNullable<QwixxState["sheets"][string]>;

describe("gameEvents", () => {
  it("is quiet when nothing notable changed", () => {
    expect(gameEvents(start, { ...start, phase: "white" })).toEqual([]);
  });

  it("reports a lock with who locked it, and a penalty", () => {
    const next: QwixxState = {
      ...start,
      lockedRows: ["red"],
      sheets: {
        ...start.sheets,
        a: { ...sheetA, locks: { ...sheetA.locks, red: true }, penalties: 1 },
      },
    };
    expect(gameEvents(start, next)).toEqual([
      { type: "lock", color: "red", players: ["a"] },
      { type: "penalty", player: "a" },
    ]);
  });

  it("announces every tied winner once, when the game ends", () => {
    const over: QwixxState = { ...start, phase: "over" };
    expect(gameEvents(start, over)).toEqual([{ type: "win", winners: ["a", "b"] }]);
    expect(gameEvents(over, over)).toEqual([]);
  });

  it("is quiet on a rematch", () => {
    const over: QwixxState = {
      ...start,
      phase: "over",
      lockedRows: ["red"],
      sheets: { ...start.sheets, a: { ...sheetA, penalties: 4 } },
    };
    expect(gameEvents(over, start)).toEqual([]);
  });
});
