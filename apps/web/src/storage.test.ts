import { beforeEach, describe, expect, it, vi } from "vitest";
import { hasSeenRules, markRulesSeen } from "./storage";

describe("rules-seen flag", () => {
  beforeEach(() => {
    // Unit tests run in Node, which has no localStorage: a tiny in-memory stand-in.
    const data = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => data.set(k, v),
    });
  });

  it("is remembered per game", () => {
    expect(hasSeenRules("qwixx")).toBe(false);
    markRulesSeen("qwixx");
    expect(hasSeenRules("qwixx")).toBe(true);
    expect(hasSeenRules("tictactoe")).toBe(false);
  });

  it("treats a throwing localStorage as not seen", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("private mode");
      },
      setItem: () => {
        throw new Error("private mode");
      },
    });
    expect(() => markRulesSeen("qwixx")).not.toThrow();
    expect(hasSeenRules("qwixx")).toBe(false);
  });
});
