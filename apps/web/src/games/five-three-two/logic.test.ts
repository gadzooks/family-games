import { createTestCtx } from "@fg/engine";
import { type FiveState, fiveThreeTwo as game, roleOrder } from "@fg/game-five-three-two";
import { describe, expect, it } from "vitest";
import { fiveEvents, handSuits, lastTrick, seatsAround, signed, tableTrick } from "./logic";

const P = ["asha", "ravi", "kiran"];
const ctx = createTestCtx(5);

function playing(): FiveState {
  const s = game.setup(P, ctx);
  return game.apply(s, { type: "trump", suit: "H" }, roleOrder(P, s.dealer)[0] as string, ctx);
}

describe("5-3-2 screen helpers", () => {
  it("puts trumps first in the hand", () => {
    expect(handSuits(null)).toEqual(["S", "H", "C", "D"]);
    expect(handSuits("C")).toEqual(["C", "S", "H", "D"]);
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
