import { createTestCtx } from "@fg/engine";
import { type QwixxState, qwixx, type Sheet } from "@fg/game-qwixx";
import { describe, expect, it } from "vitest";
import { hintFor, legalCells, quickMove } from "./legal";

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

describe("hintFor", () => {
  const nameOf = (id: string) => (id === A ? "Asha" : "Ravi");

  it("explains the roll phase", () => {
    const s = qwixx.setup([A, B], ctx);
    expect(hintFor(s, A, "red", 5, nameOf)).toBe("Roll the dice first");
    expect(hintFor(s, B, "red", 5, nameOf)).toBe("Waiting for Asha to roll");
  });

  it("names the white sum when a different number is tapped", () => {
    expect(hintFor(rolledWith(4, 5), B, "red", 7, nameOf)).toBe(
      "White dice show 9 — tap a highlighted 9, or Pass",
    );
  });

  it("explains numbers behind the last cross", () => {
    const s = rolledWith(4, 5);
    const sheet = s.sheets[B] as Sheet;
    s.sheets[B] = { ...sheet, rows: { ...sheet.rows, red: [10] } };
    expect(hintFor(s, B, "red", 9, nameOf)).toMatch(/left to right/);
  });

  it("says when the player has already used the white dice", () => {
    const s = qwixx.apply(rolledWith(4, 5), { type: "passWhite" }, B, ctx);
    expect(hintFor(s, B, "red", 9, nameOf)).toMatch(/waiting for the others/);
  });

  it("explains the color phase for active and other players", () => {
    let s = rolledWith(4, 5);
    s = qwixx.apply(s, { type: "passWhite" }, A, ctx);
    s = qwixx.apply(s, { type: "passWhite" }, B, ctx);
    expect(hintFor(s, B, "red", 5, nameOf)).toBe("Only Asha uses the colored dice now");
    // red die is 1: 4+1=5 or 5+1=6
    expect(hintFor(s, A, "red", 9, nameOf)).toBe(
      "In red, a white die + the red die makes 5 or 6 — or Pass",
    );
  });

  it("explains a locked row", () => {
    const s = { ...rolledWith(4, 5), lockedRows: ["red" as const] };
    expect(hintFor(s, B, "red", 9, nameOf)).toBe("The red row is locked");
  });
});

describe("quickMove", () => {
  it("rolls only for the player whose roll it is", () => {
    const s = qwixx.setup([A, B], ctx);
    expect(quickMove(s, A, new Map())).toEqual({ type: "roll" });
    expect(quickMove(s, B, new Map())).toBeNull();
  });

  it("never crosses off for you while a box could take the dice", () => {
    const s = rolledWith(4, 5);
    expect(quickMove(s, B, legalCells(s, B))).toBeNull();
  });

  it("passes when no box can take the dice, once", () => {
    const s = rolledWith(4, 5);
    expect(quickMove(s, B, new Map())).toEqual({ type: "passWhite" });
    const passed = qwixx.apply(s, { type: "passWhite" }, B, ctx);
    expect(quickMove(passed, B, new Map())).toBeNull();
  });

  it("passes the colored dice only for the active player", () => {
    let s = rolledWith(4, 5);
    s = qwixx.apply(s, { type: "passWhite" }, A, ctx);
    s = qwixx.apply(s, { type: "passWhite" }, B, ctx);
    expect(quickMove(s, A, new Map())).toEqual({ type: "passColor" });
    expect(quickMove(s, B, new Map())).toBeNull();
  });

  it("does nothing for someone watching", () => {
    expect(quickMove(qwixx.setup([A, B], ctx), "kiran", new Map())).toBeNull();
  });
});
