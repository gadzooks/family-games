import { createTestCtx, type PlayerId } from "@fg/engine";
import { describe, expect, it } from "vitest";
import {
  type Card,
  DECK,
  mendicot as game,
  type HandResult,
  handWinner,
  legalCards,
  type MendiAction,
  type MendiState,
  nextDealer,
  partnerOf,
  rankOf,
  teamOf,
  trickWinner,
  trumpMaker,
} from "./mendicot";

const P = ["a", "b", "c", "d"]; // a & c are team 0, b & d team 1
const ctx = () => createTestCtx(11);

function act(s: MendiState, action: MendiAction, by: PlayerId): MendiState {
  const reason = game.validate(s, action, by);
  if (reason) throw new Error(`${by} ${JSON.stringify(action)}: ${reason}`);
  return game.apply(s, action, by, ctx());
}

/** Play phase with chosen hands; dealer d, so a leads. No trumps unless given. */
function playing(hands: Record<PlayerId, Card[]>, trump: MendiState["trump"] = null): MendiState {
  return { ...game.setup(P, ctx()), phase: "play", dealer: 3, turn: 0, hands, trump };
}

/** Play the given cards in order, one trick (4 cards) at a time, starting with whoever is on turn. */
function playCards(s: MendiState, cards: Card[]): MendiState {
  let state = s;
  for (const card of cards) {
    const p = game.activePlayers(state)[0] as PlayerId;
    state = act(state, { type: "play", card }, p);
  }
  return state;
}

/** Play a whole hand: everyone plays their lowest legal card. */
function playHand(s: MendiState): MendiState {
  let state = s;
  while (state.phase === "play") {
    const p = game.activePlayers(state)[0] as PlayerId;
    const card = [...legalCards(state.hands[p] ?? [], state.trick)].sort(
      (x, y) => rankOf(x) - rankOf(y),
    )[0] as Card;
    state = act(state, { type: "play", card }, p);
  }
  return state;
}

describe("teams and deal", () => {
  it("pairs opposite seats", () => {
    expect(teamOf(P, "a")).toBe(0);
    expect(teamOf(P, "c")).toBe(0);
    expect(teamOf(P, "b")).toBe(1);
    expect(partnerOf(P, "b")).toBe("d");
  });

  it("deals 13 each from 52, showing only 5 while trumps are chosen", () => {
    const s = game.setup(P, ctx());
    expect(Object.values(s.hands).flat().sort()).toEqual([...DECK].sort());
    const v = game.viewFor(s, "a");
    expect(v.cards).toEqual(s.firstFive.a);
    expect(v.handCounts).toEqual({ a: 5, b: 5, c: 5, d: 5 });
    const maker = trumpMaker(s);
    expect(maker).toBe(P[(s.dealer + 1) % 4]);
    const after = act(s, { type: "trump", suit: "C" }, maker);
    expect(game.viewFor(after, "a").cards).toHaveLength(13);
    expect(game.activePlayers(after)).toEqual([maker]);
  });

  it("lets only the player after the dealer choose trumps", () => {
    const s = game.setup(P, ctx());
    const other = P.find((p) => p !== trumpMaker(s)) as PlayerId;
    expect(game.validate(s, { type: "trump", suit: "H" }, other)).toMatch(/after the dealer/);
  });

  it("never shows other hands", () => {
    const s = game.setup(P, ctx());
    const text = JSON.stringify(game.viewFor(s, "a"));
    for (const c of s.hands.b ?? []) expect(text).not.toContain(`"${c}"`);
    expect(game.viewFor(s, "zed").cards).toEqual([]);
  });

  it("rejects anything but 4 players", () => {
    expect(() => game.setup(["a", "b", "c"], ctx())).toThrow();
  });
});

describe("tricks", () => {
  it("follows suit and is won by the highest trump, else the highest of the suit led", () => {
    expect(legalCards(["H2", "S9"], [{ by: "a", card: "H10" }])).toEqual(["H2"]);
    const t = [
      { by: "a", card: "H9" },
      { by: "b", card: "HA" },
      { by: "c", card: "D2" },
      { by: "d", card: "H10" },
    ];
    expect(trickWinner(t, null).by).toBe("b");
    expect(trickWinner(t, "D").by).toBe("c");
  });

  it("turns pass to the right and the winner leads", () => {
    let s = playing({ a: ["H9", "S2"], b: ["HA", "S3"], c: ["H2", "S4"], d: ["H3", "S5"] });
    expect(game.validate(s, { type: "play", card: "HA" }, "b")).toMatch(/turn/);
    s = playCards(s, ["H9", "HA", "H2", "H3"]);
    expect(game.activePlayers(s)).toEqual(["b"]);
  });
});

describe("the centre pile", () => {
  const hands = () => ({
    a: ["HA", "SA", "C2", "D2"],
    b: ["H2", "S2", "C3", "D3"],
    c: ["H3", "S3", "C10", "D4"],
    d: ["H10", "S4", "C5", "D5"],
  });

  it("goes to a player who wins two tricks in a row", () => {
    let s = playing(hands());
    s = playCards(s, ["HA", "H2", "H3", "H10"]); // a wins: pile of 4, nobody takes
    expect(s.pile).toHaveLength(4);
    expect(s.streak).toBe("a");
    expect(s.taken[0]).toEqual([]);
    s = playCards(s, ["SA", "S2", "S3", "S4"]); // a again: takes all 8
    expect(s.pile).toEqual([]);
    expect(s.taken[0]).toHaveLength(8);
    expect(s.tricksTaken).toEqual([2, 0]);
    expect(s.streak).toBeNull();
    expect(game.viewFor(s, "b").tens[0]).toEqual(["H10"]);
    expect(s.log.at(-1)).toMatchObject({ t: "trick", winner: "a", took: 8 });
  });

  it("starts a fresh pile after a take, and partners' wins don't chain", () => {
    let s = playing({
      a: ["HA", "SA", "CA", "D2"],
      b: ["H2", "S2", "C2", "D3"],
      c: ["H3", "S3", "C3", "DA"],
      d: ["H4", "S4", "C4", "D4"],
    });
    s = playCards(s, ["HA", "H2", "H3", "H4", "SA", "S2", "S3", "S4"]); // a takes 8
    s = playCards(s, ["CA", "C2", "C3", "C4"]); // a wins once in the fresh pile: no take
    expect(s.pile).toHaveLength(4);
    expect(s.streak).toBe("a");
    // a leads D2, partner c wins with DA: not a's second win, so nothing is taken…
    // …but it's the last trick, so c takes what's left.
    s = playCards(s, ["D2", "D3", "DA", "D4"]);
    expect(s.taken[0]).toHaveLength(16);
    expect(s.phase).toBe("handOver");
  });

  it("does not chain wins by partners", () => {
    let s = playing({
      a: ["HA", "S2", "C2", "D2"],
      b: ["H2", "S3", "C3", "D3"],
      c: ["H3", "SA", "C4", "D4"],
      d: ["H4", "S4", "C5", "D5"],
    });
    s = playCards(s, ["HA", "H2", "H3", "H4"]); // a wins
    s = playCards(s, ["S2", "S3", "SA", "S4"]); // partner c wins
    expect(s.pile).toHaveLength(8);
    expect(s.streak).toBe("c");
  });
});

describe("winning a hand", () => {
  it("needs 3 tens for the dealing team and 2 for the other", () => {
    expect(handWinner([3, 1], 0)).toBe(0);
    expect(handWinner([2, 2], 0)).toBe(1);
    expect(handWinner([1, 3], 0)).toBe(1);
    expect(handWinner([2, 2], 1)).toBe(0);
  });

  const result = (r: Partial<HandResult>): HandResult => ({
    hand: 1,
    dealerTeam: 0,
    tens: [3, 1],
    tricks: [7, 6],
    winner: 0,
    kot: null,
    ...r,
  });

  it("passes the deal on, keeps it, or gives it to the partner", () => {
    expect(nextDealer(0, result({ winner: 0 }))).toBe(1);
    expect(nextDealer(0, result({ winner: 0, kot: "tens" }))).toBe(1);
    expect(nextDealer(0, result({ winner: 1 }))).toBe(0);
    expect(nextDealer(0, result({ winner: 1, kot: "tens" }))).toBe(2);
    expect(nextDealer(3, result({ dealerTeam: 1, winner: 0, kot: "tens" }))).toBe(1);
  });

  it("scores a hand, then deals the next one", () => {
    let s = game.setup(P, ctx());
    s = act(s, { type: "trump", suit: "S" }, trumpMaker(s));
    s = playHand(s);
    expect(s.phase).toBe("handOver");
    const r = s.results[0] as HandResult;
    expect(r.tens[0] + r.tens[1]).toBe(4);
    expect(r.tricks[0] + r.tricks[1]).toBe(13);
    expect(s.taken[0].length + s.taken[1].length).toBe(52);
    expect(r.winner).toBe(handWinner(r.tens, r.dealerTeam));
    expect(s.run).toEqual(r.kot ? null : { team: r.winner, count: 1 });
    const dealer = s.dealer;
    for (const p of P) s = act(s, { type: "ready" }, p);
    expect(s.hand).toBe(2);
    expect(s.phase).toBe("trump");
    expect(s.dealer).toBe(nextDealer(dealer, r));
  });

  /** End a hand where team 0 (dealing) catches `tens` of the tens. */
  function finishWith(s: MendiState, tens: Card[]): MendiState {
    const all = ["H10", "S10", "C10", "D10"];
    const rest = DECK.filter((c) => !all.includes(c));
    const taken: [Card[], Card[]] = [
      [...tens, ...rest.slice(0, 20)],
      [...all.filter((t) => !tens.includes(t)), ...rest.slice(20)],
    ];
    // One trick left: a's HA wins it, but the pile is empty so nothing moves.
    const base: MendiState = {
      ...s,
      phase: "play",
      dealer: 2,
      turn: 0,
      trump: "S",
      hands: { a: ["CA"], b: ["C2"], c: ["C3"], d: ["C4"] },
      trick: [],
      pile: [],
      pileTricks: 0,
      streak: null,
      taken,
      tricksTaken: [6, 6],
      log: Array.from({ length: 12 }, () => ({ t: "trick", plays: [], winner: "a", took: 0 })),
    };
    return playCards(base, ["CA", "C2", "C3", "C4"]);
  }

  it("gives a Kot for all four tens and resets the run", () => {
    const s0: MendiState = { ...game.setup(P, ctx()), run: { team: 0, count: 3 } };
    const s = finishWith(s0, ["H10", "S10", "C10", "D10"]);
    expect(s.results.at(-1)).toMatchObject({ winner: 0, kot: "tens" });
    expect(s.kots).toEqual([1, 0]);
    expect(s.run).toBeNull();
  });

  it("gives a Kot for the seventh hand in a row", () => {
    const s0: MendiState = { ...game.setup(P, ctx()), run: { team: 0, count: 6 } };
    const s = finishWith(s0, ["H10", "S10", "C10"]);
    expect(s.results.at(-1)).toMatchObject({ winner: 0, kot: "run" });
    expect(s.kots).toEqual([1, 0]);
    expect(s.run).toBeNull();
  });

  it("breaks the other team's run", () => {
    const s0: MendiState = { ...game.setup(P, ctx()), run: { team: 1, count: 5 } };
    const s = finishWith(s0, ["H10", "S10", "C10"]);
    expect(s.run).toEqual({ team: 0, count: 1 });
    expect(s.kots).toEqual([0, 0]);
  });
});

describe("game end", () => {
  it("ends between hands; most Kots wins, then most hands", () => {
    const base = { ...game.setup(P, ctx()), phase: "handOver" as const };
    const win = (team: 0 | 1): HandResult => ({
      hand: 1,
      dealerTeam: 0,
      tens: [2, 2],
      tricks: [6, 7],
      winner: team,
      kot: null,
    });
    expect(game.validate({ ...base, phase: "play" }, { type: "finish" }, "a")).toMatch(/between/);
    const kot = act({ ...base, kots: [0, 1], results: [win(0), win(0)] }, { type: "finish" }, "a");
    expect(game.result(kot).winners).toEqual(["b", "d"]);
    const hands = act({ ...base, results: [win(0), win(1), win(0)] }, { type: "finish" }, "a");
    expect(game.result(hands).winners).toEqual(["a", "c"]);
    const tie = act({ ...base, results: [win(0), win(1)] }, { type: "finish" }, "a");
    expect(game.result(tie)).toMatchObject({ over: true, winners: [] });
  });

  it("never mutates the previous state", () => {
    const s = game.setup(P, ctx());
    const frozen = JSON.parse(JSON.stringify(s));
    const t = act(s, { type: "trump", suit: "H" }, trumpMaker(s));
    playHand(t);
    expect(s).toEqual(frozen);
  });

  it("has a skip move in every phase", () => {
    let s = game.setup(P, ctx());
    for (let i = 0; i < 400 && s.phase !== "over"; i++) {
      if (s.phase === "handOver" && s.hand >= 3) {
        s = act(s, { type: "finish" }, "a");
        break;
      }
      const p = game.activePlayers(s)[0] as PlayerId;
      const a = game.skipAction?.(s, p);
      expect(a).toBeTruthy();
      s = act(s, a as MendiAction, p);
    }
    expect(s.phase).toBe("over");
  });
});

describe("restartRound", () => {
  const restart = game.restartRound as NonNullable<typeof game.restartRound>;

  it("deals the hand again: same hand and dealer, earlier results kept, trumps to choose", () => {
    const base = game.setup(P, createTestCtx(3));
    const s: MendiState = { ...base, hand: 4, dealer: 2, kots: [1, 0], trump: "S", phase: "play" };
    const again = restart(s, createTestCtx(99)) as MendiState;
    expect(again.hand).toBe(4);
    expect(again.dealer).toBe(2);
    expect(again.kots).toEqual([1, 0]);
    expect(again.results).toEqual(s.results);
    expect(again.phase).toBe("trump");
    expect(again.trump).toBeNull();
    expect(again.hands).not.toEqual(s.hands);
  });

  it("is off between hands and after the game", () => {
    const base = game.setup(P, createTestCtx(3));
    expect(restart({ ...base, phase: "handOver" }, createTestCtx(1))).toBeNull();
    expect(restart({ ...base, phase: "over" }, createTestCtx(1))).toBeNull();
  });
});
