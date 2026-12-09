import { describe, expect, it } from "vitest";
import { DICE_INTROS, INTRO_POOLS, isNewGameStart, pickIntro, seeded } from "./pick";

describe("isNewGameStart", () => {
  it("fires when a game starts from the lobby or after a finished game", () => {
    expect(isNewGameStart("lobby", "playing")).toBe(true);
    expect(isNewGameStart("over", "playing")).toBe(true);
  });

  it("stays quiet on a reload, a late join, a new round or a game ending", () => {
    expect(isNewGameStart(null, "playing")).toBe(false);
    expect(isNewGameStart("playing", "playing")).toBe(false);
    expect(isNewGameStart("playing", "over")).toBe(false);
    expect(isNewGameStart("over", "lobby")).toBe(false);
  });
});

describe("pickIntro", () => {
  it("picks the same show for the same start, so every phone matches", () => {
    for (let seq = 0; seq < 50; seq++) {
      expect(pickIntro("cards", seq)).toEqual(pickIntro("cards", seq));
    }
  });

  it("only picks from the game's pool", () => {
    for (let seq = 0; seq < 300; seq++) {
      expect(INTRO_POOLS.board).toContain(pickIntro("board", seq).id);
      expect(INTRO_POOLS.dice).toContain(pickIntro("dice", seq).id);
      expect(INTRO_POOLS.cards).not.toContain(DICE_INTROS[0]);
    }
  });

  it("gets round to every show in a pool", () => {
    for (const kind of ["cards", "dice", "board"] as const) {
      const seen = new Set(Array.from({ length: 400 }, (_, seq) => pickIntro(kind, seq).id));
      expect(seen).toEqual(new Set(INTRO_POOLS[kind]));
    }
  });
});

describe("seeded", () => {
  it("gives numbers in [0, 1), the same for the same seed", () => {
    const a = seeded(42);
    const b = seeded(42);
    for (let i = 0; i < 100; i++) {
      const x = a();
      expect(x).toBe(b());
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });
});
