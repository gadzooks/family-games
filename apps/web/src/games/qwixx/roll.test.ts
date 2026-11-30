import type { Dice } from "@fg/game-qwixx";
import { describe, expect, it } from "vitest";
import { rollEasing, rollLength, rollTimings } from "./roll";

const rolls: Dice[] = [];
for (let w1 = 1; w1 <= 6; w1++)
  for (let w2 = 1; w2 <= 6; w2++)
    for (let red = 1; red <= 6; red++) rolls.push({ w1, w2, red, yellow: 4, green: 5, blue: 6 });

describe("rollTimings", () => {
  it("varies how many dice linger, from one to four", () => {
    const counts = rolls.map((d) => rollTimings(d).filter((t) => t.straggler).length);
    expect(new Set(counts)).toEqual(new Set([1, 2, 3, 4]));
  });

  it("is the same for the same roll, and never drags on too long", () => {
    for (const dice of rolls) {
      const timings = rollTimings(dice);
      expect(rollTimings({ ...dice })).toEqual(timings);
      expect(rollLength(timings)).toBeLessThan(4000);
      const slowest = Math.max(...timings.map((t) => t.durationMs));
      expect(slowest).toBeGreaterThanOrEqual(2900);
      expect(timings.every((t) => t.turnsX !== 0 && t.turnsY !== 0)).toBe(true);
    }
  });

  it("never picks a locked color's die", () => {
    for (let w1 = 1; w1 <= 6; w1++) {
      const timings = rollTimings({ w1, w2: 2, red: 3 });
      expect(timings.slice(3).some((t) => t.straggler)).toBe(false);
      expect(timings.slice(0, 3).some((t) => t.straggler)).toBe(true);
    }
  });
});

describe("rollEasing", () => {
  it("slows down, tips just past the face and settles exactly on it", () => {
    const [timing] = rollTimings(rolls[0] as Dice);
    const stops = rollEasing(timing as NonNullable<typeof timing>)
      .slice("linear(".length, -1)
      .split(", ")
      .map((s) => Number(s.split(" ")[0]));
    const early = (stops[1] as number) - (stops[0] as number);
    const late = (stops[15] as number) - (stops[14] as number);
    expect(early).toBeGreaterThan(late * 5);
    expect(Math.max(...stops)).toBeGreaterThan(1);
    expect(stops.at(-1)).toBe(1);
  });
});
