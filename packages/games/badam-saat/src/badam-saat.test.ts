import { createTestCtx, type PlayerId } from "@fg/engine";
import { describe, expect, it } from "vitest";
import {
  type BadamAction,
  type BadamState,
  badamActionSchema,
  badamSaat,
  type Card,
  cardPoints,
  DECK,
  END_CARDS,
  emptyLanes,
  isPlayable,
  type Lanes,
  OPENER,
} from "./badam-saat";

const [A, B, C, D] = ["asha", "ravi", "kiran", "dev"] as const;
const ctx = createTestCtx(11);

const newGame = (players: PlayerId[] = [A, B, C, D], seed = 11) =>
  badamSaat.setup(players, createTestCtx(seed));

function act(s: BadamState, by: PlayerId, action: BadamAction): BadamState {
  const reason = badamSaat.validate(s, action, by);
  if (reason !== null) throw new Error(`${by} ${JSON.stringify(action)}: ${reason}`);
  return badamSaat.apply(s, action, by, ctx);
}
const why = (s: BadamState, by: PlayerId, action: BadamAction) => badamSaat.validate(s, action, by);

/** Three-player hold-back: A passes on 8♥, B and C pass, then A plays 8♥ (now callable). */
function heldBackThenPlayed(s: BadamState): BadamState {
  for (const by of [A, B, C]) s = act(s, by, { type: "pass" });
  return act(s, A, { type: "play", card: "H8" });
}

/**
 * A hand-built play-phase position: given hands, given lanes, `turn` = seat index.
 * Hands are listed seat by seat.
 */
function position(hands: Card[][], lanes: Partial<Lanes> = {}, turn = 0): BadamState {
  const seats = [A, B, C, D].slice(0, hands.length);
  const base = badamSaat.setup(seats, createTestCtx(1));
  return {
    ...base,
    hands: Object.fromEntries(seats.map((p, i) => [p, hands[i] as Card[]])),
    removed: null,
    lanes: { ...emptyLanes(), H: { low: 7, high: 7 }, ...lanes },
    turn,
  };
}

describe("dealing", () => {
  it("deals 13 each to 4 players, the whole deck, and 7♥'s holder starts", () => {
    const s = newGame();
    const all = Object.values(s.hands).flat();
    expect(Object.values(s.hands).map((h) => h.length)).toEqual([13, 13, 13, 13]);
    expect(new Set(all)).toEqual(new Set(DECK));
    expect(s.removed).toBeNull();
    expect(s.hands[s.seats[s.turn] as PlayerId]).toContain(OPENER);
    expect(badamSaat.activePlayers(s)).toEqual([s.seats[s.turn]]);
  });

  it("with 3 players removes one hidden K or A and deals 17 each", () => {
    const removedSeen = new Set<Card>();
    for (let seed = 1; seed <= 60; seed++) {
      const s = newGame([A, B, C], seed);
      expect(Object.values(s.hands).map((h) => h.length)).toEqual([17, 17, 17]);
      expect(END_CARDS).toContain(s.removed);
      expect(Object.values(s.hands).flat()).not.toContain(s.removed);
      removedSeen.add(s.removed as Card);
    }
    expect(removedSeen.size).toBeGreaterThan(4);
  });

  it("refuses fewer than 3 or more than 4 players", () => {
    expect(() => newGame([A, B])).toThrow();
    expect(() => newGame([A, B, C, D, "eve"])).toThrow();
  });
});

describe("playing cards", () => {
  it("must open with 7♥ — no other card and no pass", () => {
    const s = position([["H7", "S7", "H8"], ["C2"], ["C3"]], { H: null });
    expect(why(s, A, { type: "pass" })).toMatch(/7♥/);
    expect(why(s, A, { type: "play", card: "S7" })).not.toBeNull();
    const after = act(s, A, { type: "play", card: "H7" });
    expect(after.lanes.H).toEqual({ low: 7, high: 7 });
    expect(after.turn).toBe(1);
  });

  it("opens a suit with its 7 and builds one step at either end", () => {
    const lanes: Lanes = { ...emptyLanes(), H: { low: 5, high: 9 } };
    expect(isPlayable(lanes, "H4")).toBe(true);
    expect(isPlayable(lanes, "H10")).toBe(true);
    expect(isPlayable(lanes, "H3")).toBe(false);
    expect(isPlayable(lanes, "H6")).toBe(false);
    expect(isPlayable(lanes, "S7")).toBe(true);
    expect(isPlayable(lanes, "S8")).toBe(false);
    expect(isPlayable({ ...lanes, H: { low: 1, high: 13 } }, "H7")).toBe(false);
    expect(isPlayable({ ...lanes, S: { low: 2, high: 12 } }, "SA")).toBe(true);
    expect(isPlayable({ ...lanes, S: { low: 2, high: 12 } }, "SK")).toBe(true);
  });

  it("rejects playing out of turn, a card you don't hold, or an unplayable card", () => {
    const s = position([["H8", "C9"], ["H6"], ["S2"]]);
    expect(why(s, B, { type: "play", card: "H6" })).toMatch(/turn/);
    expect(why(s, A, { type: "play", card: "H6" })).toMatch(/don't have/);
    expect(why(s, A, { type: "play", card: "C9" })).toMatch(/can't go down/);
    const after = act(s, A, { type: "play", card: "H8" });
    expect(after.lanes.H).toEqual({ low: 7, high: 8 });
    expect(after.playedBy.H8).toBe(A);
    expect(after.log.at(-1)).toEqual({ t: "play", by: A, card: "H8" });
  });

  it("does not mutate the previous state", () => {
    const s = position([["H8", "C9"], ["H6"], ["S2"]]);
    const snapshot = JSON.stringify(s);
    act(act(s, A, { type: "play", card: "H8" }), B, { type: "pass" });
    expect(JSON.stringify(s)).toBe(snapshot);
  });
});

describe("passing and calling", () => {
  it("allows passing with a playable card and secretly records exactly those cards", () => {
    const s = position([["H8", "S7", "C9"], ["H6", "D2"], ["S2"]]);
    const after = act(s, A, { type: "pass" });
    expect(after.turn).toBe(1);
    expect(after.holdbacks[A]).toEqual(["H8", "S7"]);
    // B passes with nothing playable → nothing recorded.
    const later = act(act(after, B, { type: "play", card: "H6" }), C, { type: "pass" });
    expect(later.holdbacks[C]).toEqual([]);
  });

  it("a correct call makes every other player give the offender a card", () => {
    let s = position([
      ["H8", "C9", "S2"],
      ["H6", "D4", "DK"],
      ["S3", "CQ", "C5"],
    ]);
    s = heldBackThenPlayed(s);
    // C calls out of turn (it is B's turn).
    s = act(s, C, { type: "call", target: A, card: "H8" });
    expect(s.phase).toBe("give");
    expect(s.give).toEqual({ target: A, waiting: [B, C] });
    expect(badamSaat.activePlayers(s)).toEqual([B, C]);
    expect(why(s, B, { type: "play", card: "H6" })).not.toBeNull();
    expect(why(s, A, { type: "give", card: "C9" })).toMatch(/don't owe/);
    expect(why(s, B, { type: "give", card: "S3" })).toMatch(/don't have/);

    s = act(s, B, { type: "give", card: "DK" });
    s = act(s, C, { type: "give", card: "CQ" });
    expect(s.phase).toBe("play");
    expect(s.give).toBeNull();
    expect(s.hands[A]).toHaveLength(4);
    expect(s.hands[A]).toEqual(expect.arrayContaining(["DK", "CQ"]));
    expect(s.hands[B]).not.toContain("DK");
    expect(s.turn).toBe(1); // still B's turn
    expect(s.log.find((e) => e.t === "call")).toMatchObject({ correct: true });
  });

  it("a wrong call is logged with no penalty, and no pair can be called twice", () => {
    let s = position([
      ["H8", "C9"],
      ["H6", "D4"],
      ["S3", "C5"],
    ]);
    s = act(s, A, { type: "play", card: "H8" }); // played at once: nothing held back
    const wrong = act(s, B, { type: "call", target: A, card: "H8" });
    expect(wrong.phase).toBe("play");
    expect(wrong.hands).toEqual(s.hands);
    expect(wrong.log.at(-1)).toMatchObject({ t: "call", correct: false });
    expect(why(wrong, C, { type: "call", target: A, card: "H8" })).toMatch(/already/);
    expect(why(wrong, B, { type: "call", target: B, card: "H6" })).toMatch(/yourself/);
    expect(why(wrong, B, { type: "call", target: "nobody", card: "H6" })).not.toBeNull();
  });

  it("a hold-back stays callable after the card is finally played", () => {
    let s = position([
      ["H8", "C9"],
      ["D4", "DK"],
      ["S3", "C5"],
    ]);
    s = act(s, A, { type: "pass" });
    s = act(s, B, { type: "pass" });
    s = act(s, C, { type: "pass" });
    s = act(s, A, { type: "play", card: "H8" });
    s = act(s, B, { type: "call", target: A, card: "H8" });
    expect(s.phase).toBe("give");
  });

  it("players down to their last card don't give", () => {
    let s = position([["H8", "C9", "S2"], ["D4"], ["S3", "C5"]]);
    s = heldBackThenPlayed(s);
    s = act(s, C, { type: "call", target: A, card: "H8" });
    expect(s.give?.waiting).toEqual([C]);
  });

  it("calls are only allowed during play", () => {
    let s = position([
      ["H8", "C9"],
      ["D4", "D5"],
      ["S3", "C5"],
    ]);
    s = heldBackThenPlayed({ ...s, hands: { ...s.hands, [A]: ["H8", "C9", "S2"] } });
    s = act(s, B, { type: "call", target: A, card: "H8" });
    expect(why(s, C, { type: "call", target: B, card: "D4" })).toMatch(/during play/);
  });

  it("only cards the target has put on the table can be called", () => {
    let s = position([
      ["H8", "C9", "S2"],
      ["D4", "D5"],
      ["S3", "C5"],
    ]);
    s = act(s, A, { type: "pass" }); // A is sitting on 8♥, but hasn't played it
    expect(why(s, B, { type: "call", target: A, card: "H8" })).toMatch(/played/);
    expect(why(s, B, { type: "call", target: C, card: "H7" })).toMatch(/played/);
  });
});

describe("rounds and scoring", () => {
  it("scores each card by its distance from 7: 7 is free, A and K cost 6", () => {
    expect(cardPoints("H7")).toBe(0);
    expect(cardPoints("S6")).toBe(1);
    expect(cardPoints("S8")).toBe(1);
    expect(cardPoints("D10")).toBe(3);
    expect(cardPoints("D4")).toBe(3);
    expect(cardPoints("CJ")).toBe(4);
    expect(cardPoints("C3")).toBe(4);
    expect(cardPoints("SQ")).toBe(5);
    expect(cardPoints("S2")).toBe(5);
    expect(cardPoints("HA")).toBe(6);
    expect(cardPoints("HK")).toBe(6);
  });

  it("ends the round when a hand empties, scores the rest, and reveals hands", () => {
    let s = position([["H8"], ["HK", "S7"], ["CA", "C7", "D9"]]);
    s = { ...s, removed: "DA" };
    s = act(s, A, { type: "play", card: "H8" });
    expect(s.phase).toBe("roundOver");
    // B: K♥ 6 + 7♠ 0. C: A♣ 6 + 7♣ 0 + 9♦ 2.
    expect(s.roundScores).toEqual([{ [A]: 0, [B]: 6, [C]: 8 }]);
    expect(s.totals).toEqual({ [A]: 0, [B]: 6, [C]: 8 });
    expect(s.lastRound).toMatchObject({ round: 1, winner: A, removed: "DA" });
    expect(s.lastRound?.hands[C]).toEqual(["CA", "C7", "D9"]);
    expect(badamSaat.activePlayers(s)).toEqual([A, B, C]);
    expect(badamSaat.result(s).over).toBe(false);
  });

  it("deals the next round once everyone is ready", () => {
    let s = position([["H8"], ["HK"], ["CA"]]);
    s = act(s, A, { type: "play", card: "H8" });
    s = act(s, B, { type: "ready" });
    expect(why(s, B, { type: "ready" })).toMatch(/Already/);
    s = act(s, A, { type: "ready" });
    expect(s.phase).toBe("roundOver");
    s = act(s, C, { type: "ready" });
    expect(s.phase).toBe("play");
    expect(s.round).toBe(2);
    expect(s.log).toEqual([]);
    expect(s.lanes).toEqual(emptyLanes());
    expect(Object.values(s.hands).map((h) => h.length)).toEqual([17, 17, 17]);
    expect(s.totals).toEqual({ [A]: 0, [B]: 6, [C]: 6 });
  });

  it("keeps dealing rounds for as long as the table wants", () => {
    let s = position([["H8"], ["HK"], ["CK"]]);
    s = { ...s, round: 12 };
    s = act(s, A, { type: "play", card: "H8" });
    expect(s.phase).toBe("roundOver");
    for (const p of [A, B, C]) s = act(s, p, { type: "ready" });
    expect(s.round).toBe(13);
  });

  it("ends when anyone taps End game between rounds; lowest total wins (ties share)", () => {
    let s = position([["H8"], ["HK"], ["CK"]]);
    s = { ...s, totals: { [A]: 31, [B]: 24, [C]: 24 } };
    expect(why(s, B, { type: "finish" })).toMatch(/between rounds/);
    s = act(s, A, { type: "play", card: "H8" });
    s = act(s, C, { type: "ready" });
    expect(badamSaat.result(s).over).toBe(false);
    s = act(s, B, { type: "finish" });
    expect(s.phase).toBe("over");
    expect(badamSaat.activePlayers(s)).toEqual([]);
    expect(why(s, A, { type: "finish" })).toMatch(/between rounds/);
    // A went out (+0); B and C each held a king (+6) and tie on 30.
    expect(badamSaat.result(s)).toEqual({
      over: true,
      winners: [B, C],
      scores: { [A]: 31, [B]: 30, [C]: 30 },
    });
  });
});

describe("viewFor", () => {
  it("shows only your own hand and hides hold-backs and the removed card", () => {
    let s = newGame([A, B, C], 4);
    const opener = s.seats[s.turn] as PlayerId;
    s = act(s, opener, { type: "play", card: OPENER });
    const v = badamSaat.viewFor(s, A);
    expect(v.me).toBe(A);
    expect(v.hand).toEqual(s.hands[A]);
    expect(v.handCounts[B]).toBe(s.hands[B]?.length);
    expect(v.hasRemoved).toBe(true);
    const json = JSON.stringify(v);
    expect(json).not.toContain("holdbacks");
    expect(json).not.toContain(`"${s.removed}"`);
    for (const card of s.hands[B] ?? []) expect(v.hand).not.toContain(card);
  });

  it("shows gift cards only to the giver and the receiver", () => {
    let s = position([
      ["H8", "C9"],
      ["H6", "D4", "DK"],
      ["S3", "CQ", "C5"],
    ]);
    s = heldBackThenPlayed({ ...s, hands: { ...s.hands, [A]: ["H8", "C9", "S2"] } });
    s = act(s, C, { type: "call", target: A, card: "H8" });
    s = act(s, B, { type: "give", card: "DK" });
    const gift = (p: PlayerId) => badamSaat.viewFor(s, p).log.find((e) => e.t === "give");
    expect(gift(A)).toMatchObject({ card: "DK" });
    expect(gift(B)).toMatchObject({ card: "DK" });
    expect(gift(C)).toMatchObject({ card: null });
  });

  it("only shows your own hold-backs, and nothing to someone without a seat", () => {
    let s = position([["H8", "C9"], ["H6"], ["S3"]]);
    s = act(s, A, { type: "pass" });
    expect(badamSaat.viewFor(s, A).myHoldbacks).toEqual(["H8"]);
    expect(badamSaat.viewFor(s, B).myHoldbacks).toEqual([]);
    const outsider = badamSaat.viewFor(s, "stranger");
    expect(outsider.me).toBeNull();
    expect(outsider.hand).toEqual([]);
    expect(outsider.myHoldbacks).toEqual([]);
  });
});

describe("skipAction", () => {
  it("plays the costliest card that fits, else passes; gives the costliest card", () => {
    const opening = position([["H7", "C9"], ["H6"], ["S3"]], { H: null });
    expect(badamSaat.skipAction?.(opening, A)).toEqual({ type: "play", card: "H7" });
    expect(badamSaat.skipAction?.(opening, B)).toBeNull();
    let s = position([
      ["H8", "C9"],
      ["H6", "D7", "DK"],
      ["S3", "CQ"],
    ]);
    expect(badamSaat.skipAction?.(s, A)).toEqual({ type: "play", card: "H8" });
    expect(badamSaat.skipAction?.({ ...s, turn: 2 }, C)).toEqual({ type: "pass" });
    s = heldBackThenPlayed({ ...s, hands: { ...s.hands, [A]: ["H8", "C9", "S2"] } });
    s = act(s, C, { type: "call", target: A, card: "H8" });
    expect(badamSaat.skipAction?.(s, B)).toEqual({ type: "give", card: "DK" });
  });
});

describe("actionSchema", () => {
  it("accepts real cards and rejects junk", () => {
    expect(badamActionSchema.safeParse({ type: "play", card: "H10" }).success).toBe(true);
    expect(badamActionSchema.safeParse({ type: "play", card: "H1" }).success).toBe(false);
    expect(badamActionSchema.safeParse({ type: "play", card: "X7" }).success).toBe(false);
    expect(badamActionSchema.safeParse({ type: "call", target: B, card: "SK" }).success).toBe(true);
    expect(badamActionSchema.safeParse({ type: "shout" }).success).toBe(false);
  });
});
