import { createTestCtx } from "@fg/engine";
import { type SariMove, type SariState, saripat } from "@fg/game-saripat";
import { describe, expect, it } from "vitest";
import { quickMove } from "./quick";

const ctx = createTestCtx(5);
const [A, B] = ["asha", "ravi"];
const fresh = () => saripat.setup([A, B], ctx) as SariState;

describe("quickMove", () => {
  it("rolls only for the player whose turn it is", () => {
    const s = fresh();
    expect(quickMove(s, A, [])).toEqual({ type: "roll" });
    expect(quickMove(s, B, [])).toBeNull();
  });

  it("makes the move when there's only one, and leaves a choice to the player", () => {
    const s: SariState = { ...fresh(), phase: "move", dice: [6, 6], used: [false, false] };
    const one: SariMove = { owner: A, token: 2, die: 1, to: 0 };
    expect(quickMove(s, A, [one])).toEqual({ type: "move", owner: A, token: 2, die: 1 });
    expect(quickMove(s, A, [one, { ...one, token: 3 }])).toBeNull();
  });

  it("does nothing on someone else's turn or once it's over", () => {
    expect(quickMove(fresh(), B, [])).toBeNull();
    expect(quickMove({ ...fresh(), phase: "over" }, A, [])).toBeNull();
  });
});
