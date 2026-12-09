import { describe, expect, it } from "vitest";
import { cursorKeys, step } from "./use-game-keys";

describe("step", () => {
  const items = ["a", "b", "c"];
  it("starts at the first item going right and the last going left", () => {
    expect(step(items, null, 1)).toBe("a");
    expect(step(items, null, -1)).toBe("c");
  });
  it("moves and wraps round", () => {
    expect(step(items, "a", 1)).toBe("b");
    expect(step(items, "c", 1)).toBe("a");
    expect(step(items, "a", -1)).toBe("c");
  });
  it("starts over when the highlighted item has gone", () => {
    expect(step(items, "z", 1)).toBe("a");
  });
  it("is null with nothing to pick", () => {
    expect(step([], null, 1)).toBeNull();
  });
});

describe("cursorKeys", () => {
  it("binds the arrows and A / D", () => {
    let at: string | null = "b";
    const keys = cursorKeys(["a", "b", "c"], at, (x) => {
      at = x;
    });
    keys.arrowright?.();
    expect(at).toBe("c");
    keys.a?.();
    expect(at).toBe("a");
  });
});
