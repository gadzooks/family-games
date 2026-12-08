import { createTestCtx } from "@fg/engine";
import { type BadamState, badamSaat, emptyLanes } from "@fg/game-badam-saat";
import { describe, expect, it } from "vitest";
import { badamEvents } from "./events";

const A = "asha";
const B = "ravi";
const C = "kiran";
const ctx = createTestCtx(3);

function position(hands: string[][], lanes = {}): BadamState {
  const base = badamSaat.setup([A, B, C], ctx);
  return {
    ...base,
    hands: {
      [A]: hands[0] ?? [],
      [B]: hands[1] ?? [],
      [C]: hands[2] ?? [],
    },
    lanes: { ...emptyLanes(), H: { low: 7, high: 7 }, ...lanes },
    turn: 0,
  };
}
const view = (s: BadamState) => badamSaat.viewFor(s, A);

describe("badamEvents", () => {
  it("reports a play that opens a suit", () => {
    const s = position([["S7", "C2"], ["D3"], ["D4"]]);
    const next = badamSaat.apply(s, { type: "play", card: "S7" }, A, ctx);
    expect(badamEvents(view(s), view(next))).toEqual([
      { type: "play", by: A, card: "S7" },
      { type: "open", suit: "S" },
    ]);
  });

  it("reports calls, a completed suit, and the round ending", () => {
    let s = position(
      [
        ["HK", "C2"],
        ["D3", "D9"],
        ["D4", "D5"],
      ],
      { H: { low: 1, high: 12 } },
    );
    s = badamSaat.apply(s, { type: "pass" }, A, ctx);
    const called = badamSaat.apply(s, { type: "call", target: A, card: "C2" }, B, ctx);
    expect(badamEvents(view(s), view(called))).toEqual([
      { type: "call", by: B, target: A, card: "C2", correct: false },
    ]);
    const out = position([["HK"], ["D3"], ["D4"]], { H: { low: 1, high: 12 } });
    const done = badamSaat.apply(out, { type: "play", card: "HK" }, A, ctx);
    expect(badamEvents(view(out), view(done)).map((e) => e.type)).toEqual([
      "play",
      "complete",
      "out",
    ]);
  });

  it("stays quiet across a new deal", () => {
    let s = position([["H8"], ["D3"], ["D4"]]);
    s = badamSaat.apply(s, { type: "play", card: "H8" }, A, ctx);
    let next = s;
    for (const p of [A, B, C]) next = badamSaat.apply(next, { type: "ready" }, p, ctx);
    expect(badamEvents(view(s), view(next))).toEqual([]);
  });
});
