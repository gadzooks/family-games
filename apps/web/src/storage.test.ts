import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  forgetEverything,
  gameIntros,
  hasSeenRules,
  markRulesSeen,
  quickPlay,
  savedLastRoom,
  savedMe,
  savedName,
  savedOptions,
  savedToken,
  saveGameIntros,
  saveLastRoom,
  saveName,
  saveOptions,
  saveQuickPlay,
  saveSignIn,
  saveToken,
  saveUndoDelayMs,
  showScale,
  TOKEN_KEEP_MS,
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

describe("round trips", () => {
  beforeEach(memoryStorage);

  it("reads back what it wrote, typed", () => {
    vi.stubGlobal("navigator", { webdriver: false });
    saveSignIn("sess", { id: "u1", name: " Asha " });
    expect(savedMe()).toEqual({ id: "u1", name: " Asha " });
    expect(savedName()).toBe("Asha");
    saveOptions("saripat", { quickStart: true });
    expect(savedOptions("saripat")).toEqual({ quickStart: true });
    expect(savedOptions("qwixx")).toBeNull();
    saveQuickPlay(true);
    expect(quickPlay()).toBe(true);
    saveGameIntros(false);
    expect(gameIntros()).toBe(false);
    saveUndoDelayMs(2000);
    expect(undoDelayMs()).toBe(2000);
  });

  it("treats unreadable stored values as missing", () => {
    localStorage.setItem("fg:me", "{not json");
    localStorage.setItem("fg:undo-ms", "soon");
    vi.stubGlobal("navigator", { webdriver: false });
    expect(savedMe()).toBeNull();
    expect(undoDelayMs()).toBe(3500);
  });
});

describe("seat tokens", () => {
  beforeEach(memoryStorage);
  const DAY = 24 * 60 * 60 * 1000;

  it("drops tokens not saved for a month, keeping the rest", () => {
    saveToken("OLD1", "a", 0);
    saveToken("NEW1", "b", TOKEN_KEEP_MS - DAY);
    saveToken("KQRT", "c", TOKEN_KEEP_MS + DAY);
    const now = TOKEN_KEEP_MS + DAY;
    expect(savedToken("OLD1", now)).toBeUndefined();
    expect(savedToken("NEW1", now)).toBe("b");
    expect(savedToken("KQRT", now)).toBe("c");
  });

  it("reads a token saved in the old plain-text form, and dates it rather than dropping it", () => {
    localStorage.setItem("fg:token:WXYZ", "plain");
    expect(savedToken("WXYZ")).toBe("plain");
    saveToken("KQRT", "c", 10 * TOKEN_KEEP_MS);
    expect(savedToken("WXYZ", 10 * TOKEN_KEEP_MS)).toBe("plain");
    saveToken("KQRT", "c", 12 * TOKEN_KEEP_MS);
    expect(localStorage.getItem("fg:token:WXYZ")).toBeNull();
  });

  it("never hands out an expired token, and fixes or drops odd ones", () => {
    saveToken("KQRT", "c", 0);
    expect(savedToken("KQRT", TOKEN_KEEP_MS + 1)).toBeUndefined();
    localStorage.setItem("fg:token:FUTR", JSON.stringify({ token: "f", at: 1e15 }));
    localStorage.setItem("fg:token:JUNK", JSON.stringify({ at: 5 }));
    saveToken("KQRT", "c", 1000);
    expect(savedToken("FUTR", 1000)).toBe("f");
    expect(localStorage.getItem("fg:token:JUNK")).toBeNull();
    saveToken("KQRT", "c", 1000 + TOKEN_KEEP_MS + 1);
    expect(savedToken("FUTR")).toBeUndefined();
  });
});
