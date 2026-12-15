import { describe, expect, it } from "vitest";
import { afterGame, NO_STREAK, STREAK_TIERS, streakTier } from "./streak";

describe("win streaks", () => {
  it("a win adds one, anything else ends the run; the best is kept", () => {
    let s = NO_STREAK;
    for (const won of [true, true, true, false, true]) s = afterGame(s, won);
    expect(s).toEqual({ count: 1, best: 3 });
  });

  it("two in a row is the first tier, and each tier needs more wins than the last", () => {
    expect(streakTier(1)).toBeNull();
    expect(streakTier(2)?.title).toBe("On a roll");
    expect(streakTier(3)?.title).toBe("Hat-trick!");
    expect(streakTier(6)?.title).toBe("Unstoppable!");
    expect(streakTier(40)?.title).toBe("Legendary!");
    const mins = STREAK_TIERS.map((t) => t.min);
    expect(mins).toEqual([...mins].sort((a, b) => a - b));
  });
});
