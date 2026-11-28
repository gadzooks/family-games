import { createTestCtx } from "@fg/engine";
import { type QwixxState, qwixx } from "@fg/game-qwixx";
import { describe, expect, it } from "vitest";
import { legalCells } from "./legal";

const ctx = createTestCtx(3);
const [A, B] = ["asha", "ravi"];

function rolledWith(w1: number, w2: number): QwixxState {
  const s = qwixx.apply(qwixx.setup([A, B], ctx), { type: "roll" }, A, ctx);
  return { ...s, dice: { w1, w2, red: 1, yellow: 2, green: 3, blue: 4 } };
}

describe("legalCells", () => {
  it("offers the white sum in every row during the white phase", () => {
    const cells = legalCells(rolledWith(4, 5), B);
    expect([...cells.keys()].sort()).toEqual(["blue:9", "green:9", "red:9", "yellow:9"]);
  });

  it("offers nothing once the player has passed", () => {
    const s = qwixx.apply(rolledWith(4, 5), { type: "passWhite" }, A, ctx);
    expect(legalCells(s, A).size).toBe(0);
    expect(legalCells(s, B).size).toBe(4);
  });

  it("offers white+color sums only to the active player in the color phase", () => {
    let s = rolledWith(4, 5);
    s = qwixx.apply(s, { type: "passWhite" }, A, ctx);
    s = qwixx.apply(s, { type: "passWhite" }, B, ctx);
    expect(legalCells(s, B).size).toBe(0);
    // red: 4+1=5, 5+1=6; yellow: 6, 7; green: 7, 8; blue: 8, 9
    expect([...legalCells(s, A).keys()].sort()).toEqual(
      ["blue:8", "blue:9", "green:7", "green:8", "red:5", "red:6", "yellow:6", "yellow:7"].sort(),
    );
  });
});
