import { createTestCtx, type GameCtx } from "@fg/engine";
import { describe, expect, it } from "vitest";
import {
  BOARD,
  type C5Action,
  type C5State,
  type Card,
  CELLS,
  CORNERS,
  cellsFor,
  DECK,
  findNewLines,
  connectFive as game,
  isDead,
  legalPlays,
  twinOf,
} from "./connect-five";

const ctx = createTestCtx(7);
const P2 = ["a", "b"];
const P4 = ["a", "b", "c", "d"];

/** A fresh game with chips (team per cell) and hands set by hand. */
function position(
  players: string[],
  chips: Record<number, number> = {},
  hands: Record<string, Card[]> = {},
): C5State {
  const s = game.setup(players, ctx);
  const board = [...s.chips];
  for (const [cell, team] of Object.entries(chips)) board[Number(cell)] = team;
  return { ...s, chips: board, hands: { ...s.hands, ...hands } };
}

/** Validate then apply, failing the test on an illegal move. */
function act(s: C5State, action: C5Action, by: string, c: GameCtx = ctx): C5State {
  const problem = game.validate(s, action, by);
  if (problem) throw new Error(problem);
  return game.apply(s, action, by, c);
}

const cell = (r: number, c: number) => r * 10 + c;
const row = (r: number, from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => cell(r, from + i));
const own = (cells: number[], team: number) => Object.fromEntries(cells.map((c) => [c, team]));

function deepFreeze<T>(o: T): T {
  if (o && typeof o === "object") {
    Object.freeze(o);
    for (const v of Object.values(o)) deepFreeze(v);
  }
  return o;
}

const totalCards = (s: C5State) =>
  s.deck.length + s.discard.length + Object.values(s.hands).reduce((n, h) => n + h.length, 0);

describe("board", () => {
  it("is the family's printed board: free corners and every non-Jack card twice", () => {
    for (const c of CORNERS) expect(BOARD[c]).toBeNull();
    const cards = BOARD.filter((c): c is Card => c !== null);
    expect(cards).toHaveLength(96);
    expect(cards.some((c) => c.endsWith("J"))).toBe(false);
    expect(new Set(cards).size).toBe(48);
    for (const card of cards) {
      const [x, y] = cellsFor(card) as [number, number];
      expect(cellsFor(card)).toHaveLength(2);
      expect(twinOf(x)).toBe(y);
      expect(twinOf(y)).toBe(x);
    }
    // Spot checks against the printed sheet: top row, a middle row, bottom row.
    expect(BOARD.slice(0, 10)).toEqual([
      null,
      "D6",
      "D7",
      "D8",
      "D9",
      "D10",
      "DQ",
      "DK",
      "DA",
      null,
    ]);
    expect(BOARD.slice(50, 60)).toEqual([
      "SA",
      "H7",
      "D9",
      "HA",
      "H4",
      "H5",
      "H6",
      "C7",
      "SQ",
      "C9",
    ]);
    expect(BOARD.slice(90)).toEqual([null, "S9", "S8", "S7", "S6", "S5", "S4", "S3", "S2", null]);
    expect(cellsFor("DJ")).toEqual([]);
  });

  it("deals from two full decks", () => {
    expect(DECK).toHaveLength(104);
    expect(DECK.filter((c) => c === "SA")).toHaveLength(2);
  });
});

describe("setup", () => {
  it.each([
    [2, 2, 2, 7],
    [3, 3, 1, 6],
    [4, 2, 2, 6],
    [6, 3, 1, 5],
  ])("%i players: %i sides, %i lines to win, %i cards each", (n, teams, target, hand) => {
    const players = ["a", "b", "c", "d", "e", "f"].slice(0, n);
    const s = game.setup(players, ctx);
    expect(s.teams).toBe(teams);
    expect(s.target).toBe(target);
    for (const p of players) expect(s.hands[p]).toHaveLength(hand);
    expect(totalCards(s)).toBe(104);
    expect(game.activePlayers(s)).toEqual(["a"]);
  });

  it("refuses 5 players", () => {
    expect(game.playerCounts).toEqual([2, 3, 4, 6]);
    expect(() => game.setup(["a", "b", "c", "d", "e"], ctx)).toThrow();
  });

  it("seats partners apart so turns alternate between teams", () => {
    const s = game.setup(["a", "b", "c", "d", "e", "f"], ctx);
    // Teams of the 6 seats in order: 0 1 2 0 1 2.
    const teams = s.seats.map((p) => game.viewFor(s, p).myTeam);
    expect(teams).toEqual([0, 1, 2, 0, 1, 2]);
  });
});

describe("playing a card", () => {
  const [x, y] = cellsFor("H7") as [number, number];

  it("covers either matching space, draws back up and passes the turn", () => {
    for (const target of [x, y]) {
      const s = position(P2, {}, { a: ["H7", "S2"] });
      const deckTop = s.deck[0];
      const next = act(s, { type: "play", card: "H7", cell: target }, "a");
      expect(next.chips[target]).toBe(0);
      expect(next.hands.a).toEqual(["S2", deckTop]);
      expect(next.discard).toEqual(["H7"]);
      expect(next.lastPlayed.a).toBe("H7");
      expect(game.activePlayers(next)).toEqual(["b"]);
      expect(totalCards(next)).toBe(totalCards(s));
    }
  });

  it("refuses a covered space, a mismatched one, a corner and an unheld card", () => {
    const s = position(P2, { [x]: 1 }, { a: ["H7", "DJ"] });
    expect(game.validate(s, { type: "play", card: "H7", cell: x }, "a")).toMatch(/taken/);
    expect(game.validate(s, { type: "play", card: "H7", cell: y }, "a")).toBeNull();
    expect(game.validate(s, { type: "play", card: "H7", cell: 55 }, "a")).toMatch(/match/);
    expect(game.validate(s, { type: "play", card: "DJ", cell: 0 }, "a")).toMatch(/corner/);
    expect(game.validate(s, { type: "play", card: "S2", cell: 0 }, "a")).toMatch(/have/);
    expect(game.validate(s, { type: "play", card: "H7", cell: y }, "b")).toMatch(/turn/);
  });

  it("a two-eyed Jack covers any open space", () => {
    const s = position(P2, { 44: 1 }, { a: ["CJ"] });
    expect(game.validate(s, { type: "play", card: "CJ", cell: 44 }, "a")).toMatch(/taken/);
    const next = act(s, { type: "play", card: "CJ", cell: 45 }, "a");
    expect(next.chips[45]).toBe(0);
  });

  it("a one-eyed Jack removes an opponent's chip, never your own team's or a corner", () => {
    const s = position(P4, { 44: 1, 46: 0 }, { a: ["SJ"] });
    expect(game.validate(s, { type: "play", card: "SJ", cell: 46 }, "a")).toMatch(/own/);
    expect(game.validate(s, { type: "play", card: "SJ", cell: 0 }, "a")).toMatch(/no chip/);
    expect(game.validate(s, { type: "play", card: "SJ", cell: 47 }, "a")).toMatch(/no chip/);
    const next = act(s, { type: "play", card: "SJ", cell: 44 }, "a");
    expect(next.chips[44]).toBeNull();
    expect(next.log.at(-1)).toMatchObject({ t: "remove", cell: 44, team: 1 });
  });

  it("a one-eyed Jack can't break a finished line", () => {
    const line = row(4, 2, 6);
    const s = { ...position(P2, own(line, 1), { a: ["HJ"] }), lines: [{ team: 1, cells: line }] };
    expect(game.validate(s, { type: "play", card: "HJ", cell: cell(4, 4) }, "a")).toMatch(
      /finished/,
    );
  });

  it("reshuffles the discards when the draw pile runs out", () => {
    const s = { ...position(P2, {}, { a: ["H7"] }), deck: [], discard: ["S2", "S3"] };
    const next = act(s, { type: "play", card: "H7", cell: x }, "a");
    expect(next.hands.a).toHaveLength(1);
    expect(next.discard).toEqual([]);
    expect(next.deck).toHaveLength(2);
    expect(next.log.some((e) => e.t === "reshuffle")).toBe(true);
  });
});

describe("dead cards", () => {
  const [x, y] = cellsFor("C5") as [number, number];

  it("swaps a dead card once a turn, before playing", () => {
    const s = position(P2, { [x]: 0, [y]: 1 }, { a: ["C5", "C5", "H7"] });
    expect(isDead(s.chips, "C5")).toBe(true);
    expect(game.validate(s, { type: "swap", card: "H7" }, "a")).toMatch(/still be played/);
    const swapped = act(s, { type: "swap", card: "C5" }, "a");
    expect(swapped.hands.a).toHaveLength(3);
    expect(swapped.turn).toBe(0);
    expect(game.validate(swapped, { type: "swap", card: "C5" }, "a")).toMatch(/one dead card/);
    const played = act(
      swapped,
      { type: "play", card: "H7", cell: cellsFor("H7")[0] as number },
      "a",
    );
    expect(played.swapped).toBe(false);
  });

  it("allows a pass only when nothing can be played", () => {
    const s = position(P2, { [x]: 0, [y]: 1 }, { a: ["C5", "C5"] });
    expect(game.validate(s, { type: "pass" }, "a")).toMatch(/Swap/);
    const stuck = { ...s, swapped: true };
    expect(legalPlays(stuck, "a")).toEqual([]);
    expect(act(stuck, { type: "pass" }, "a").turn).toBe(1);
    const open = position(P2, {}, { a: ["C5"] });
    expect(game.validate(open, { type: "pass" }, "a")).toMatch(/can play/);
  });
});

describe("lines", () => {
  const none: never[] = [];

  it.each([
    ["across", row(3, 2, 6)],
    ["down", [12, 22, 32, 42, 52]],
    ["diagonal", [22, 33, 44, 55, 66]],
    ["anti-diagonal", [27, 36, 45, 54, 63]],
  ])("finds a line %s", (_, cells) => {
    const chips = Array(CELLS).fill(null);
    for (const c of cells) chips[c] = 0;
    expect(findNewLines(chips, none, 0, cells[2] as number)).toEqual([cells]);
    expect(findNewLines(chips, none, 1, cells[2] as number)).toEqual([]);
  });

  it("counts a corner as everyone's", () => {
    const chips = Array(CELLS).fill(null);
    for (const c of row(0, 1, 4)) chips[c] = 1;
    expect(findNewLines(chips, none, 1, 4)).toEqual([row(0, 0, 4)]);
  });

  it("makes two lines from a run of nine sharing one chip", () => {
    const chips = Array(CELLS).fill(null);
    for (const c of row(5, 0, 8)) chips[c] = 0;
    expect(findNewLines(chips, none, 0, cell(5, 4))).toEqual([row(5, 0, 4), row(5, 4, 8)]);
  });

  it("doesn't count a second line sharing two chips with the first", () => {
    const chips = Array(CELLS).fill(null);
    for (const c of row(5, 0, 7)) chips[c] = 0;
    const first = [{ team: 0, cells: row(5, 0, 4) }];
    expect(findNewLines(chips, first, 0, cell(5, 7))).toEqual([]);
  });

  it("wins with two lines when two sides play", () => {
    const first = row(1, 1, 5);
    const s = {
      ...position(P4, { ...own(first, 0), ...own(row(7, 1, 4), 0) }, { a: ["DJ"] }),
      lines: [{ team: 0, cells: first }],
    };
    // Partner "c" is also team 0: their chips count for "a".
    const next = act(s, { type: "play", card: "DJ", cell: cell(7, 5) }, "a");
    expect(next.winner).toBe(0);
    expect(game.activePlayers(next)).toEqual([]);
    expect(game.result(next)).toEqual({
      over: true,
      winners: ["a", "c"],
      scores: { a: 2, b: 0, c: 2, d: 0 },
    });
    expect(game.validate(next, { type: "pass" }, "b")).toMatch(/over/);
  });

  it("wins with one line when three sides play", () => {
    const s = position(["a", "b", "c"], own(row(2, 1, 4), 0), { a: ["DJ"] });
    const next = act(s, { type: "play", card: "DJ", cell: cell(2, 5) }, "a");
    expect(game.result(next)).toMatchObject({ over: true, winners: ["a"] });
  });

  it("one line isn't enough with two sides", () => {
    const s = position(P2, own(row(2, 1, 4), 0), { a: ["DJ"] });
    const next = act(s, { type: "play", card: "DJ", cell: cell(2, 5) }, "a");
    expect(next.lines).toHaveLength(1);
    expect(game.result(next).over).toBe(false);
  });
});

describe("views and purity", () => {
  it("shows only your own hand and never the deck", () => {
    const s = game.setup(P2, ctx);
    const v = game.viewFor(s, "a");
    expect(v.cards).toEqual(s.hands.a);
    expect(v.handCounts).toEqual({ a: 7, b: 7 });
    expect(v.deckCount).toBe(s.deck.length);
    expect(JSON.stringify(v)).not.toContain(JSON.stringify(s.hands.b));
    expect(v).not.toHaveProperty("deck");
    expect(v).not.toHaveProperty("hands");
    expect(game.viewFor(s, "watcher")).toMatchObject({ me: null, myTeam: null, cards: [] });
  });

  it("never mutates the state it is given", () => {
    const [x] = cellsFor("H7") as [number];
    const s = deepFreeze(position(P2, { 44: 1 }, { a: ["H7", "SJ"] }));
    expect(() => game.apply(s, { type: "play", card: "H7", cell: x }, "a", ctx)).not.toThrow();
    expect(() => game.apply(s, { type: "play", card: "SJ", cell: 44 }, "a", ctx)).not.toThrow();
  });
});

describe("random games", () => {
  it.each([2, 3, 4, 6])("%i players always move legally and finish", (n) => {
    const players = ["a", "b", "c", "d", "e", "f"].slice(0, n);
    for (let seed = 1; seed <= 20; seed++) {
      const c = createTestCtx(seed);
      let s = game.setup(players, c);
      let turns = 0;
      while (!game.result(s).over) {
        const p = game.activePlayers(s)[0] as string;
        const plays = legalPlays(s, p);
        const pick = plays[Math.floor(c.random() * plays.length)];
        const action = pick ? { type: "play" as const, ...pick } : game.skipAction?.(s, p);
        if (!action) throw new Error("No move");
        s = act(s, action, p, c);
        expect(totalCards(s)).toBe(104);
        if (++turns > 2000) throw new Error("Game never ended");
      }
    }
  });
});
