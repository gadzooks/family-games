import { createTestCtx, type PlayerId } from "@fg/engine";
import { describe, expect, it } from "vitest";
import {
  beats,
  type Card,
  DECK,
  type FiveAction,
  type FiveState,
  fiveThreeTwo as game,
  givable,
  legalCards,
  playableCards,
  pullSchedule,
  rankOf,
  roleOrder,
  TRICK_PAUSE_MS,
  targetsFor,
  trickWinner,
  trumpsBroken,
} from "./five-three-two";

const P = ["a", "b", "c"];
const ctx = () => createTestCtx(7);

function act(s: FiveState, action: FiveAction, by: PlayerId): FiveState {
  const reason = game.validate(s, action, by);
  if (reason) throw new Error(`${by} ${JSON.stringify(action)}: ${reason}`);
  return game.apply(s, action, by, ctx());
}

/** A state in the play phase with hand-picked cards. Dealer is c, so a has 5, b 3, c 2. */
function playing(hands: Record<PlayerId, Card[]>, trump: FiveState["trump"] = "S"): FiveState {
  const s = game.setup(P, ctx());
  return {
    ...s,
    dealer: 2,
    turn: 0,
    phase: "play",
    hands,
    firstFive: {},
    trump,
    tricks: { a: 0, b: 0, c: 0 },
  };
}

/** Play out a whole round: everyone plays their lowest legal card. */
function playRound(s: FiveState): FiveState {
  let state = s;
  while (state.phase === "play") {
    const p = game.activePlayers(state)[0] as PlayerId;
    const card = [...playableCards(state, p, state.hands[p] ?? [])].sort(
      (x, y) => rankOf(x) - rankOf(y),
    )[0] as Card;
    state = act(state, { type: "play", card }, p);
  }
  return state;
}

describe("leading trumps", () => {
  // a = dealer, so b chose trumps (hearts) and c is the 3-trick player.
  const table = (log: FiveState["log"] = []) => ({
    seats: ["a", "b", "c"],
    dealer: 0,
    trump: "H" as const,
    log,
    trick: [],
  });
  const cut: FiveState["log"] = [
    {
      t: "trick",
      plays: [
        { by: "b", card: "S9" },
        { by: "c", card: "H8" },
        { by: "a", card: "SA" },
      ],
      winner: "c",
    },
  ];

  it("can't lead a trump before anyone has cut", () => {
    expect(playableCards(table(), "c", ["H9", "S8", "DK"])).toEqual(["S8", "DK"]);
  });
  it("lets the player who chose trumps lead them any time", () => {
    expect(playableCards(table(), "b", ["H9", "S8"])).toEqual(["H9", "S8"]);
  });
  it("lets anyone lead trumps once someone has cut", () => {
    expect(trumpsBroken(cut, "H", "b")).toBe(true);
    expect(playableCards(table(cut), "c", ["H9", "S8"])).toEqual(["H9", "S8"]);
  });
  it("lets anyone lead trumps once the player who chose them has played one", () => {
    const makerLed: FiveState["log"] = [
      {
        t: "trick",
        plays: [
          { by: "b", card: "HA" },
          { by: "c", card: "H8" },
          { by: "a", card: "H9" },
        ],
        winner: "b",
      },
    ];
    expect(trumpsBroken(makerLed, "H", "b")).toBe(true);
    expect(playableCards(table(makerLed), "c", ["H9", "S8"])).toEqual(["H9", "S8"]);
    // Following a trump lead with one counts too.
    const makerFollowed: FiveState["log"] = [
      {
        t: "trick",
        plays: [
          { by: "c", card: "HK" },
          { by: "a", card: "H8" },
          { by: "b", card: "H9" },
        ],
        winner: "c",
      },
    ];
    expect(playableCards(table(makerFollowed), "a", ["HQ", "S8"])).toEqual(["HQ", "S8"]);
  });
  it("lets a player with only trumps lead one", () => {
    expect(playableCards(table(), "a", ["H9", "HK"])).toEqual(["H9", "HK"]);
  });
  it("doesn't count trumps led and followed as a cut", () => {
    const led: FiveState["log"] = [
      {
        t: "trick",
        // c holds only trumps so leads one; b (who chose trumps) has none left to follow.
        plays: [
          { by: "c", card: "HA" },
          { by: "a", card: "H8" },
          { by: "b", card: "S9" },
        ],
        winner: "c",
      },
    ];
    expect(trumpsBroken(led, "H", "b")).toBe(false);
  });
  it("doesn't limit following: a void player may still cut", () => {
    const t = { ...table(), trick: [{ by: "b", card: "S9" }] };
    expect(playableCards(t, "c", ["H9", "DK"])).toEqual(["H9", "DK"]);
  });
});

describe("deck and deal", () => {
  it("has 30 distinct cards: 8–A in every suit plus 7♥ and 7♠", () => {
    expect(DECK).toHaveLength(30);
    expect(new Set(DECK).size).toBe(30);
    expect(DECK).toContain("H7");
    expect(DECK).toContain("S7");
    expect(DECK).not.toContain("D7");
    expect(DECK).not.toContain("C7");
  });

  it("deals 10 cards each, the whole pack, and starts with the trump choice", () => {
    const s = game.setup(P, ctx());
    expect(s.phase).toBe("trump");
    expect(Object.values(s.hands).flat().sort()).toEqual([...DECK].sort());
    for (const p of P) {
      expect(s.hands[p]).toHaveLength(10);
      expect(s.firstFive[p]).toHaveLength(5);
      for (const c of s.firstFive[p] ?? []) expect(s.hands[p]).toContain(c);
    }
  });

  it("rejects anything but 3 players", () => {
    expect(() => game.setup(["a", "b"], ctx())).toThrow();
    expect(() => game.setup(["a", "b", "c", "d"], ctx())).toThrow();
  });
});

describe("roles", () => {
  it("gives the seat after the dealer 5, the next 3 and the dealer 2", () => {
    expect(roleOrder(P, 0)).toEqual(["b", "c", "a"]);
    expect(targetsFor(P, 0)).toEqual({ b: 5, c: 3, a: 2 });
    expect(targetsFor(P, 2)).toEqual({ a: 5, b: 3, c: 2 });
  });

  it("lets only the 5-player choose trumps, then they lead", () => {
    const s = game.setup(P, ctx());
    const five = roleOrder(P, s.dealer)[0] as PlayerId;
    const other = P.find((p) => p !== five) as PlayerId;
    expect(game.activePlayers(s)).toEqual([five]);
    expect(game.validate(s, { type: "trump", suit: "H" }, other)).toMatch(/5-trick/);
    const after = act(s, { type: "trump", suit: "H" }, five);
    expect(after.trump).toBe("H");
    expect(after.phase).toBe("play");
    expect(game.activePlayers(after)).toEqual([five]);
  });

  it("moves the deal on one seat each round, so roles rotate", () => {
    let s = game.setup(P, ctx());
    const first = s.dealer;
    s = act(s, { type: "trump", suit: "S" }, roleOrder(P, s.dealer)[0] as PlayerId);
    s = playRound(s);
    expect(s.phase).toBe("roundOver");
    for (const p of P) s = act(s, { type: "ready" }, p);
    expect(s.round).toBe(2);
    expect(s.dealer).toBe((first + 1) % 3);
  });
});

describe("hidden cards", () => {
  it("shows only the first 5 cards while trumps are chosen, then all 10", () => {
    const s = game.setup(P, ctx());
    const v = game.viewFor(s, "a");
    expect(v.hand).toEqual(s.firstFive.a);
    expect(v.handCounts).toEqual({ a: 5, b: 5, c: 5 });
    const five = roleOrder(P, s.dealer)[0] as PlayerId;
    const after = act(s, { type: "trump", suit: "D" }, five);
    expect(game.viewFor(after, "a").hand).toHaveLength(10);
  });

  it("never shows other hands, and gives a spectator nothing", () => {
    const s = game.setup(P, ctx());
    const text = JSON.stringify(game.viewFor(s, "a"));
    for (const c of s.hands.b ?? []) expect(text).not.toContain(`"${c}"`);
    expect(game.viewFor(s, "zed").hand).toEqual([]);
    expect(game.viewFor(s, "zed").me).toBeNull();
  });
});

describe("tricks", () => {
  it("must follow the suit led if you can", () => {
    expect(legalCards(["H8", "S9", "HK"], [{ by: "a", card: "H10" }])).toEqual(["H8", "HK"]);
    expect(legalCards(["S9", "DA"], [{ by: "a", card: "H10" }])).toEqual(["S9", "DA"]);
    expect(legalCards(["S9", "DA"], [])).toEqual(["S9", "DA"]);
  });

  it("is won by the highest trump, else the highest card of the suit led", () => {
    expect(beats("HA", "HK", "H", "S")).toBe(true);
    expect(beats("S7", "HA", "H", "S")).toBe(true);
    expect(beats("DA", "H8", "H", "S")).toBe(false);
    const t = [
      { by: "a", card: "H9" },
      { by: "b", card: "HA" },
      { by: "c", card: "D10" },
    ];
    expect(trickWinner(t, "S").by).toBe("b");
    expect(trickWinner(t, "D").by).toBe("c");
    expect(trickWinner(t, null).by).toBe("b");
  });

  it("rejects a card that doesn't follow suit and plays out a trick", () => {
    let s = playing({ a: ["H9", "C8"], b: ["HA", "S8"], c: ["D10", "C9"] });
    s = act(s, { type: "play", card: "H9" }, "a");
    expect(game.validate(s, { type: "play", card: "S8" }, "b")).toBe("Follow the suit led");
    expect(game.validate(s, { type: "play", card: "D10" }, "c")).toMatch(/turn/);
    s = act(s, { type: "play", card: "HA" }, "b");
    s = act(s, { type: "play", card: "D10" }, "c");
    expect(s.tricks.b).toBe(1);
    expect(s.trick).toEqual([]);
    expect(game.activePlayers(s)).toEqual(["b"]);
    expect(s.log.at(-1)).toMatchObject({ t: "trick", winner: "b" });
  });

  it("ends the round after 10 tricks, scoring tricks minus target", () => {
    let s = game.setup(P, ctx());
    s = act(s, { type: "trump", suit: "C" }, roleOrder(P, s.dealer)[0] as PlayerId);
    s = playRound(s);
    expect(s.phase).toBe("roundOver");
    const r = s.lastRound;
    expect(r).not.toBeNull();
    expect(Object.values(r?.tricks ?? {}).reduce((x, y) => x + y, 0)).toBe(10);
    for (const p of P) {
      expect(r?.scores[p]).toBe((r?.tricks[p] ?? 0) - (r?.targets[p] ?? 0));
    }
    expect(Object.values(s.totals).reduce((x, y) => x + y, 0)).toBe(0);
    expect(game.activePlayers(s).sort()).toEqual(P);
  });
});

describe("bot pacing", () => {
  it("pauses bots after a trick is won mid-round, not after a single play or the round's end", () => {
    const pause = game.botPauseMs as NonNullable<typeof game.botPauseMs>;
    let s = playing({ a: ["H9", "C8"], b: ["HA", "S8"], c: ["D10", "C9"] });
    const one = act(s, { type: "play", card: "H9" }, "a");
    expect(pause(s, one)).toBe(0);
    s = act(one, { type: "play", card: "HA" }, "b");
    const done = act(s, { type: "play", card: "D10" }, "c");
    expect(pause(s, done)).toBe(TRICK_PAUSE_MS);
    const end = playRound(done);
    expect(end.phase).toBe("roundOver");
  });
});

describe("pulling", () => {
  it("schedules one pull per extra trick, in pagat's order", () => {
    // Dealer a: b is the 5-player, c the 3, a the 2.
    expect(pullSchedule(P, 0, { b: 2, c: -1, a: -1 })).toEqual([
      { taker: "b", victim: "a" },
      { taker: "b", victim: "c" },
    ]);
    expect(pullSchedule(P, 0, { b: -3, c: 1, a: 2 })).toEqual([
      { taker: "c", victim: "b" },
      { taker: "a", victim: "b" },
      { taker: "a", victim: "b" },
    ]);
    expect(pullSchedule(P, 0, { b: 0, c: 0, a: 0 })).toEqual([]);
  });

  /** Round 2 after a round where a made 7 tricks (target 5), b 1 (3), c 2 (2). */
  function pulling(): FiveState {
    const s = game.setup(P, ctx());
    const before: FiveState = {
      ...s,
      phase: "roundOver",
      dealer: 2,
      lastRound: {
        round: 1,
        targets: { a: 5, b: 3, c: 2 },
        tricks: { a: 7, b: 1, c: 2 },
        scores: { a: 2, b: -2, c: 0 },
      },
    };
    let r = before;
    for (const p of P) r = act(r, { type: "ready" }, p);
    // Dealer is now a: b has 5, c 3, a 2. Pulls are settled by last round's scores.
    expect(r.dealer).toBe(0);
    return act(r, { type: "trump", suit: "S" }, "b");
  }

  it("makes the over-target player pull face down, then give one back", () => {
    let s = pulling();
    expect(s.phase).toBe("pull");
    expect(game.activePlayers(s)).toEqual(["a"]);
    expect(s.pull?.steps).toEqual([
      { taker: "a", victim: "b" },
      { taker: "a", victim: "b" },
    ]);
    expect(game.validate(s, { type: "play", card: s.hands.a?.[0] as Card }, "a")).toBe("Not now");
    expect(game.validate(s, { type: "give", card: s.hands.a?.[0] as Card }, "a")).toMatch(/Take/);
    expect(game.validate(s, { type: "take", index: 10 }, "a")).toMatch(/Pick/);

    const picked = s.pull?.faceDown[3] as Card;
    s = act(s, { type: "take", index: 3 }, "a");
    expect(s.hands.a).toHaveLength(11);
    expect(s.hands.a).toContain(picked);
    expect(s.hands.b).not.toContain(picked);
    const give = givable(s.hands.a ?? []).find((c) => c !== picked) as Card;
    s = act(s, { type: "give", card: give }, "a");
    expect(s.hands.a).toHaveLength(10);
    expect(s.hands.b).toContain(give);
    expect(s.pull?.steps).toHaveLength(1);

    s = act(s, { type: "take", index: 0 }, "a");
    const again = givable(s.hands.a ?? [])[0] as Card;
    s = act(s, { type: "give", card: again }, "a");
    expect(s.hands.b).toContain(again);
    expect(s.phase).toBe("play");
    expect(game.activePlayers(s)).toEqual(["b"]);
    expect(Object.values(s.hands).flat().sort()).toEqual([...DECK].sort());
  });

  it("lets the taker give back any card, the taken one too, but not a suit's last card", () => {
    const hand = ["SA", "S9", "HK", "H9", "H7", "DA"];
    // DA is the only diamond, so it must stay; one spade may go (one stays).
    expect(givable(hand)).toEqual(["SA", "S9", "HK", "H9", "H7"]);
    expect(givable(["SA", "HK"])).toEqual([]);
  });

  it("validates give-backs with the keep-1-of-a-suit rule", () => {
    let s = pulling();
    s = act(s, { type: "take", index: 0 }, "a");
    const hand = s.hands.a ?? [];
    const ok = givable(hand);
    expect(ok.length).toBeGreaterThan(0);
    for (const c of hand) {
      const reason = game.validate(s, { type: "give", card: c }, "a");
      if (ok.includes(c)) expect(reason).toBeNull();
      else expect(reason).toMatch(/at least 1/);
    }
    // The card just taken can go straight back if its suit isn't emptied.
    const taken = s.pull?.taken as Card;
    expect(game.validate(s, { type: "give", card: taken }, "a")).toBe(
      ok.includes(taken) ? null : "Keep at least 1 card of that suit",
    );
  });

  it("reshuffles the victim's cards for each pull from the same player", () => {
    let s = pulling();
    s = act(s, { type: "take", index: 0 }, "a");
    s = act(s, { type: "give", card: givable(s.hands.a ?? [])[0] as Card }, "a");
    // Second pull from b: a fresh face-down order of b's whole hand, given-back card included.
    const down = s.pull?.faceDown ?? [];
    expect([...down].sort()).toEqual([...(s.hands.b ?? [])].sort());
    expect(down).not.toEqual(s.hands.b);
  });

  it("shows the pulled cards only to the two players involved", () => {
    let s = pulling();
    expect(JSON.stringify(game.viewFor(s, "a"))).not.toContain("faceDown");
    expect(game.viewFor(s, "a").pull).toMatchObject({ stage: "take", cardsDown: 10 });
    s = act(s, { type: "take", index: 0 }, "a");
    const taken = s.pull?.taken as Card;
    expect(game.viewFor(s, "a").pull?.taken).toBe(taken);
    expect(game.viewFor(s, "b").pull?.taken).toBe(taken);
    expect(game.viewFor(s, "c").pull?.taken).toBeNull();
    expect(game.viewFor(s, "c").log.at(-1)).toMatchObject({ t: "take", card: null });
    expect(game.viewFor(s, "b").log.at(-1)).toMatchObject({ t: "take", card: taken });
  });
});

describe("game end", () => {
  it("finishes between rounds; the highest total wins and ties share", () => {
    const s: FiveState = {
      ...game.setup(P, ctx()),
      phase: "roundOver",
      totals: { a: 2, b: 2, c: -4 },
    };
    expect(game.validate({ ...s, phase: "play" }, { type: "finish" }, "a")).toMatch(/between/);
    const over = act(s, { type: "finish" }, "c");
    expect(game.result(over)).toEqual({ over: true, winners: ["a", "b"], scores: s.totals });
    expect(game.activePlayers(over)).toEqual([]);
  });

  it("never mutates the previous state", () => {
    const s = game.setup(P, ctx());
    const frozen = JSON.parse(JSON.stringify(s));
    act(s, { type: "trump", suit: "H" }, roleOrder(P, s.dealer)[0] as PlayerId);
    expect(s).toEqual(frozen);
  });

  it("has a sensible skip move in every phase", () => {
    let s = game.setup(P, ctx());
    for (let i = 0; i < 200 && s.phase !== "over"; i++) {
      if (s.phase === "roundOver" && s.round >= 3) {
        s = act(s, { type: "finish" }, "a");
        break;
      }
      const p = game.activePlayers(s)[0] as PlayerId;
      const a = game.skipAction?.(s, p);
      expect(a).toBeTruthy();
      s = act(s, a as FiveAction, p);
    }
    expect(s.phase).toBe("over");
  });
});

describe("restartRound", () => {
  const restart = game.restartRound as NonNullable<typeof game.restartRound>;

  it("deals the round again: same round and dealer, totals and last round (the pulls) kept", () => {
    const base = game.setup(P, ctx());
    const lastRound = {
      round: 2,
      targets: { a: 5, b: 3, c: 2 },
      tricks: { a: 6, b: 2, c: 2 },
      scores: { a: 1, b: -1, c: 0 },
    };
    const s: FiveState = {
      ...base,
      round: 3,
      dealer: 1,
      phase: "play",
      trump: "H",
      totals: { a: 4, b: -2, c: -2 },
      lastRound,
    };
    const again = restart(s, createTestCtx(99)) as FiveState;
    expect(again.round).toBe(3);
    expect(again.dealer).toBe(1);
    expect(again.totals).toEqual(s.totals);
    expect(again.lastRound).toEqual(lastRound);
    expect(again.phase).toBe("trump");
    expect(again.trump).toBeNull();
    expect(again.hands).not.toEqual(s.hands);
  });

  it("is off between rounds and after the game", () => {
    const base = game.setup(P, ctx());
    expect(restart({ ...base, phase: "roundOver" }, ctx())).toBeNull();
    expect(restart({ ...base, phase: "over" }, ctx())).toBeNull();
  });
});
