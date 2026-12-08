import { describe, expect, it } from "vitest";
import { DOUBLE_TAP_MS, doubleTapOf } from "./use-double-tap";

describe("doubleTapOf", () => {
  it("needs an earlier tap", () => {
    expect(doubleTapOf(null, 100)).toBeNull();
  });
  it("counts a quick second tap and names the first tap", () => {
    expect(doubleTapOf({ key: "H7", at: 100 }, 100 + DOUBLE_TAP_MS)).toBe("H7");
  });
  it("ignores a slow second tap", () => {
    expect(doubleTapOf({ key: "H7", at: 100 }, 101 + DOUBLE_TAP_MS)).toBeNull();
  });
});
