import { describe, expect, it } from "vitest";
import { cardSchema, deck, rankLabel, rankValue, STANDARD_RANKS, sortCards, suitOf } from "./cards";

describe("cards", () => {
  it("reads a card id", () => {
    expect(suitOf("H10")).toBe("H");
    expect(rankLabel("H10")).toBe("10");
    expect(rankLabel("SA")).toBe("A");
  });

  it("builds a deck suit by suit in the order given", () => {
    expect(deck(["S", "D"], ["9", "A"])).toEqual(["S9", "SA", "D9", "DA"]);
    expect(deck(["S", "H", "D", "C"], STANDARD_RANKS)).toHaveLength(52);
  });

  it("numbers ranks from the lowest value", () => {
    const acesHigh = rankValue(STANDARD_RANKS, 2);
    expect(acesHigh("C2")).toBe(2);
    expect(acesHigh("SA")).toBe(14);
    expect(acesHigh("S1")).toBe(-1);
  });

  it("accepts only cards with the game's ranks", () => {
    expect(cardSchema().safeParse("H10").success).toBe(true);
    expect(cardSchema().safeParse("H1").success).toBe(false);
    expect(cardSchema().safeParse("X9").success).toBe(false);
    expect(cardSchema(["7", "8", "A"]).safeParse("S2").success).toBe(false);
    expect(cardSchema(["7", "8", "A"]).safeParse("SA").success).toBe(true);
  });

  it("sorts by suit order, then rank", () => {
    const rank = rankValue(STANDARD_RANKS, 2);
    expect(sortCards(["DA", "S2", "HK", "SA", "C3"], rank)).toEqual(["S2", "SA", "HK", "C3", "DA"]);
    expect(sortCards(["C3", "D2"], rank, ["S", "H", "D", "C"])).toEqual(["D2", "C3"]);
  });
});
