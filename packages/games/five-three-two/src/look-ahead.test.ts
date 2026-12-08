import { createTestCtx } from "@fg/engine";
import { describe, expect, it } from "vitest";
import { type FiveView, fiveThreeTwo as game } from "./five-three-two";
import { guessHands, lookAhead, voids } from "./look-ahead";

/** Bob's view in a play position: Ann led a spade, Bob is out of spades. */
function position(): FiveView {
  const s = game.setup(["ann", "bob", "cat"], createTestCtx(4));
  const state = {
    ...s,
    phase: "play" as const,
    trump: "H" as const,
    hands: {
      ann: ["S8", "S9", "D8"],
      bob: ["H8", "D9", "C8"],
      cat: ["SK", "DA", "C9"],
    },
    trick: [],
    turn: s.seats.indexOf("ann"),
    log: [
      {
        t: "trick" as const,
        plays: [
          { by: "ann", card: "SA" },
          { by: "bob", card: "CA" },
          { by: "cat", card: "SQ" },
        ],
        winner: "ann",
      },
    ],
  };
  return game.viewFor({ ...state, turn: state.seats.indexOf("bob") }, "bob");
}

describe("look-ahead", () => {
  it("notices who has shown out of a suit", () => {
    const v = voids(position());
    expect([...(v.bob ?? [])]).toEqual(["S"]);
    expect(v.ann?.size).toBe(0);
  });

  it("guesses hidden hands of the right size, never giving a card to someone void in it", () => {
    const view = position();
    const ctx = createTestCtx(9);
    for (let i = 0; i < 20; i++) {
      const hands = guessHands(view, ctx);
      expect(hands.ann).toHaveLength(view.handCounts.ann as number);
      expect(hands.cat).toHaveLength(view.handCounts.cat as number);
      const all = [...(hands.ann ?? []), ...(hands.cat ?? [])];
      expect(all.some((c) => view.hand.includes(c))).toBe(false);
      expect(new Set(all).size).toBe(all.length);
    }
  });

  it("returns a legal card", () => {
    const view = { ...position(), trick: [{ by: "ann", card: "S8" }] };
    const card = lookAhead(view, createTestCtx(2), 10);
    expect(view.hand).toContain(card);
  });
});
