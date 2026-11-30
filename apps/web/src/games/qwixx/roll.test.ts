import type { Dice } from "@fg/game-qwixx";
import { describe, expect, it } from "vitest";
import { rollLength, rollTimings, SPIN_MS } from "./roll";

const dice: Dice = { w1: 1, w2: 2, red: 3, yellow: 4, green: 5, blue: 6 };

describe("rollTimings", () => {
  it("keeps one or two dice rolling longer, the same way for the same roll", () => {
    for (let w1 = 1; w1 <= 6; w1++) {
      for (let blue = 1; blue <= 6; blue++) {
        const timings = rollTimings({ ...dice, w1, blue });
        const slow = timings.filter((t) => t.straggler);
        expect(slow.length).toBeGreaterThanOrEqual(1);
        expect(slow.length).toBeLessThanOrEqual(2);
        expect(slow.every((t) => t.durationMs > SPIN_MS)).toBe(true);
        expect(rollLength(timings)).toBeLessThan(3000);
        expect(rollTimings({ ...dice, w1, blue })).toEqual(timings);
      }
    }
  });

  it("never picks a locked color's die", () => {
    for (let w1 = 1; w1 <= 6; w1++) {
      const timings = rollTimings({ w1, w2: 2, red: 3 });
      expect(timings.slice(3).some((t) => t.straggler)).toBe(false);
    }
  });
});
