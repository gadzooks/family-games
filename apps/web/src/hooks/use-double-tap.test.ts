import { describe, expect, it } from "vitest";
import { DOUBLE_TAP_MS, isDoubleTap } from "./use-double-tap";

describe("isDoubleTap", () => {
  it("needs an earlier tap", () => {
    expect(isDoubleTap(null, "H7", 100)).toBe(false);
  });
  it("counts a quick second tap on the same key", () => {
    expect(isDoubleTap({ key: "H7", at: 100 }, "H7", 100 + DOUBLE_TAP_MS)).toBe(true);
  });
  it("ignores a slow second tap", () => {
    expect(isDoubleTap({ key: "H7", at: 100 }, "H7", 101 + DOUBLE_TAP_MS)).toBe(false);
  });
  it("ignores a quick tap on a different key", () => {
    expect(isDoubleTap({ key: "H7", at: 100 }, "H8", 150)).toBe(false);
  });
});
