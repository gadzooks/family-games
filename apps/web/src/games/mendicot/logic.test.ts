import { createTestCtx } from "@fg/engine";
import { mendicot as game, type MendiState, trumpMaker } from "@fg/game-mendicot";
import { describe, expect, it } from "vitest";
import { handSuits, mendiEvents, myTeam, seatsAround, tableTrick, teamName } from "./logic";

const P = ["asha", "ravi", "kiran", "dev"];
const ctx = createTestCtx(5);

/** One move by whoever is on turn, the host's "skip" move. */
function step(s: MendiState): MendiState {
  const p = game.activePlayers(s)[0] as string;
  const a = game.skipAction?.(s, p);
  if (!a) throw new Error("no move");
  return game.apply(s, a, p, ctx);
}

function playing(): MendiState {
  const s = game.setup(P, ctx);
  return game.apply(s, { type: "trump", suit: "H" }, trumpMaker(s), ctx);
}

describe("Mendicot screen helpers", () => {
  it("puts trumps first in the hand", () => {
    expect(handSuits("D")).toEqual(["D", "S", "H", "C"]);
  });

  it("puts your partner across and the next player on your right", () => {
    expect(seatsAround(P, "ravi")).toEqual({
      bottom: "ravi",
      right: "kiran",
      top: "dev",
      left: "asha",
    });
  });

  it("shows the finished trick until the next lead", () => {
    let s = playing();
    for (let i = 0; i < 4; i++) s = step(s);
    const v = game.viewFor(s, "asha");
    expect(tableTrick(v).plays).toHaveLength(4);
    expect(tableTrick(v).winner).not.toBeNull();
    const next = game.viewFor(step(s), "asha");
    expect(tableTrick(next)).toEqual({ plays: next.trick, winner: null, took: 0 });
  });

  it("names teams Us and Them", () => {
    const v = game.viewFor(playing(), "ravi");
    expect(myTeam(v, "ravi")).toBe(1);
    expect(teamName(v, "ravi", 1, (id) => id)).toBe("Us");
    expect(teamName(v, "ravi", 0, (id) => id)).toBe("Them");
  });

  it("reports a pile taken with its tens, and the end of a hand", () => {
    let s = playing();
    let pileSeen = false;
    while (s.phase === "play") {
      const before = game.viewFor(s, "asha");
      s = step(s);
      const events = mendiEvents(before, game.viewFor(s, "asha"));
      for (const e of events) {
        if (e.type === "pile") {
          pileSeen = true;
          expect(e.tricks).toBeGreaterThan(0);
          for (const t of e.tens) expect(t.slice(1)).toBe("10");
        }
        if (e.type === "hand") expect(s.phase).toBe("handOver");
      }
    }
    expect(pileSeen).toBe(true);
  });
});
