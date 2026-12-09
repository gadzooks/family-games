import { describe, expect, it } from "vitest";
import { allowedCounts, countFits, countLabel } from "./player-counts";

describe("player counts", () => {
  it("covers min to max by default", () => {
    expect(allowedCounts({ minPlayers: 2, maxPlayers: 5 })).toEqual([2, 3, 4, 5]);
    expect(countLabel({ minPlayers: 2, maxPlayers: 5 })).toBe("2–5");
    expect(countLabel({ minPlayers: 4, maxPlayers: 4 })).toBe("4");
  });

  it("follows a game's own list", () => {
    const c5 = { minPlayers: 2, maxPlayers: 6, playerCounts: [2, 3, 4, 6] };
    expect(countLabel(c5)).toBe("2–4 or 6");
    expect(countFits(c5, 5)).toBe(false);
    expect(countFits(c5, 6)).toBe(true);
    expect(countLabel({ minPlayers: 2, maxPlayers: 8, playerCounts: [2, 4, 6, 8] })).toBe(
      "2, 4, 6 or 8",
    );
  });
});
