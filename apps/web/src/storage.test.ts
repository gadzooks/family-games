import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  forgetEverything,
  hasSeenRules,
  markRulesSeen,
  savedLastRoom,
  savedName,
  savedToken,
  saveLastRoom,
  saveName,
  saveToken,
  showScale,
  undoDelayMs,
} from "./storage";

/** Unit tests run in Node, which has no localStorage: a tiny in-memory stand-in. */
function memoryStorage() {
  const data = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => data.set(k, v),
    removeItem: (k: string) => data.delete(k),
    key: (i: number) => [...data.keys()][i] ?? null,
    get length() {
      return data.size;
    },
  });
}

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

describe("last room and reset", () => {
  beforeEach(memoryStorage);

  it("remembers the last room, and Reset forgets name, room and seat tokens only", () => {
    saveName("Asha");
    saveLastRoom("KQRT");
    saveToken("KQRT", "tok");
    markRulesSeen("qwixx");
    expect(savedLastRoom()).toBe("KQRT");
    forgetEverything();
    expect(savedName()).toBe("");
    expect(savedLastRoom()).toBeNull();
    expect(savedToken("KQRT")).toBeUndefined();
    expect(hasSeenRules("qwixx")).toBe(true);
  });
});

describe("undo delay", () => {
  beforeEach(memoryStorage);

  it("defaults to 3.5 s, can be overridden, and is 0 under automation", () => {
    vi.stubGlobal("navigator", { webdriver: false });
    expect(undoDelayMs()).toBe(3500);
    localStorage.setItem("fg:undo-ms", "1200");
    expect(undoDelayMs()).toBe(1200);
    localStorage.removeItem("fg:undo-ms");
    vi.stubGlobal("navigator", { webdriver: true });
    expect(undoDelayMs()).toBe(0);
  });
});

describe("show scale", () => {
  beforeEach(memoryStorage);

  it("is 1 for people, 0.1 under automation, and can be overridden", () => {
    vi.stubGlobal("navigator", { webdriver: false });
    expect(showScale()).toBe(1);
    vi.stubGlobal("navigator", { webdriver: true });
    expect(showScale()).toBe(0.1);
    localStorage.setItem("fg:show-scale", "1");
    expect(showScale()).toBe(1);
  });
});
