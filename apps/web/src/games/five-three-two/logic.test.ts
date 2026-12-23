import { createTestCtx } from "@fg/engine";
import { type FiveState, fiveThreeTwo as game, roleOrder } from "@fg/game-five-three-two";
import { describe, expect, it } from "vitest";
import { fiveEvents, isCut, lastTrick, seatsAround, signed, tableTrick, trumpHint } from "./logic";

const P = ["asha", "ravi", "kiran"];
const ctx = createTestCtx(5);

function playing(): FiveState {
  const s = game.setup(P, ctx);
  return game.apply(s, { type: "trump", suit: "H" }, roleOrder(P, s.dealer)[0] as string, ctx);
}

describe("5-3-2 screen helpers", () => {
  it("says why a suit is suggested as trumps", () => {
    expect(trumpHint(["SK", "H8", "SA", "H9", "D10"])).toBe("♠ looks best: 2 cards, A K");
    expect(trumpHint(["H8", "H9", "H10", "S8", "D9"])).toBe("♥ looks best: 3 cards");
  });

  it("calls a trump on a trick led in another suit a cut", () => {
    expect(isCut([{ by: "a", card: "H5" }], 0, "S")).toBe(false); // the lead is never a cut
    expect(
      isCut(
        [
          { by: "a", card: "H5" },
          { by: "b", card: "S2" },
        ],
        1,
        "S",
      ),
    ).toBe(true);
    expect(
      isCut(
        [
          { by: "a", card: "S5" },
          { by: "b", card: "S2" },
        ],
        1,
        "S",
      ),
    ).toBe(false);
    expect(
      isCut(
        [
          { by: "a", card: "H5" },
          { by: "b", card: "D2" },
        ],
        1,
        "S",
      ),
    ).toBe(false);
    expect(
      isCut(
        [
          { by: "a", card: "H5" },
          { by: "b", card: "S2" },
        ],
        1,
        null,
      ),
    ).toBe(false);
  });

  it("seats the next player on your right", () => {
    expect(seatsAround(P, "ravi")).toEqual({ bottom: "ravi", right: "kiran", left: "asha" });
  });

  it("shows the finished trick until the next lead, then the new one", () => {
    let s = playing();
    for (let i = 0; i < 3; i++) {
      const p = game.activePlayers(s)[0] as string;
      const a = game.skipAction?.(s, p);
      if (!a) throw new Error("no move");
      s = game.apply(s, a, p, ctx);
    }
    const v = game.viewFor(s, "asha");
    expect(lastTrick(v)?.plays).toHaveLength(3);
    expect(tableTrick(v).winner).toBe(lastTrick(v)?.winner);
    const p = game.activePlayers(s)[0] as string;
    const lead = game.skipAction?.(s, p);
    if (!lead) throw new Error("no move");
    const next = game.viewFor(game.apply(s, lead, p, ctx), "asha");
    expect(lastTrick(next)).toBeNull();
    expect(tableTrick(next)).toEqual({ plays: next.trick, winner: null });
    expect(fiveEvents(game.viewFor(s, "asha"), next)).toEqual([]);
  });

  it("reports a finished trick", () => {
    let s = playing();
    let prev = game.viewFor(s, "asha");
    for (let i = 0; i < 3; i++) {
      prev = game.viewFor(s, "asha");
      const p = game.activePlayers(s)[0] as string;
      const a = game.skipAction?.(s, p);
      if (!a) throw new Error("no move");
      s = game.apply(s, a, p, ctx);
    }
    const events = fiveEvents(prev, game.viewFor(s, "asha"));
    expect(events).toEqual([{ type: "trick", winner: lastTrick(game.viewFor(s, "asha"))?.winner }]);
  });

  it("signs scores", () => {
    expect([signed(2), signed(0), signed(-3)]).toEqual(["+2", "0", "−3"]);
  });
});
