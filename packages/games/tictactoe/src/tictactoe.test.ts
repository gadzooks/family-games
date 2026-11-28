import { createTestCtx } from "@fg/engine";
import { describe, expect, it } from "vitest";
import { type TicTacToeState, tictactoe } from "./tictactoe";

const X = "asha";
const O = "ravi";
const ctx = createTestCtx();

/** Play cells alternately starting with X; asserts every move is legal. */
function play(cells: number[]): TicTacToeState {
  let s = tictactoe.setup([X, O], ctx);
  for (const cell of cells) {
    const by = s.turn;
    const action = { type: "place" as const, cell };
    expect(tictactoe.validate(s, action, by)).toBeNull();
    s = tictactoe.apply(s, action, by, ctx);
  }
  return s;
}

describe("tictactoe setup", () => {
  it("starts empty with the first seat to move", () => {
    const s = tictactoe.setup([X, O], ctx);
    expect(s.board).toEqual(Array(9).fill(null));
    expect(s.turn).toBe(X);
    expect(tictactoe.activePlayers(s)).toEqual([X]);
    expect(tictactoe.result(s)).toEqual({ over: false });
  });

  it("rejects the wrong number of players", () => {
    expect(() => tictactoe.setup([X], ctx)).toThrow();
    expect(() => tictactoe.setup([X, O, "kiran"], ctx)).toThrow();
  });
});

describe("tictactoe moves", () => {
  it("applies a legal move and passes the turn", () => {
    const s = play([4]);
    expect(s.board[4]).toBe(X);
    expect(s.turn).toBe(O);
    expect(tictactoe.activePlayers(s)).toEqual([O]);
  });

  it("does not mutate the previous state", () => {
    const before = tictactoe.setup([X, O], ctx);
    tictactoe.apply(before, { type: "place", cell: 0 }, X, ctx);
    expect(before.board[0]).toBeNull();
    expect(before.turn).toBe(X);
  });

  it("rejects an occupied cell", () => {
    const s = play([4]);
    expect(tictactoe.validate(s, { type: "place", cell: 4 }, O)).toMatch(/taken/);
  });

  it("rejects a move out of turn", () => {
    const s = play([4]);
    expect(tictactoe.validate(s, { type: "place", cell: 0 }, X)).toMatch(/not your turn/);
  });

  it("rejects a non-player", () => {
    const s = play([]);
    expect(tictactoe.validate(s, { type: "place", cell: 0 }, "stranger")).toMatch(/not in/);
  });

  it("rejects moves after the game is over", () => {
    const s = play([0, 3, 1, 4, 2]); // X wins top row
    expect(tictactoe.validate(s, { type: "place", cell: 8 }, O)).toMatch(/over/);
  });
});

describe("tictactoe wins", () => {
  // X takes the given line; O plays elsewhere in cells that never complete a line.
  const cases: { name: string; x: [number, number, number]; o: [number, number] }[] = [
    { name: "top row", x: [0, 1, 2], o: [3, 4] },
    { name: "middle row", x: [3, 4, 5], o: [0, 1] },
    { name: "bottom row", x: [6, 7, 8], o: [0, 1] },
    { name: "left column", x: [0, 3, 6], o: [1, 2] },
    { name: "middle column", x: [1, 4, 7], o: [0, 2] },
    { name: "right column", x: [2, 5, 8], o: [0, 1] },
    { name: "main diagonal", x: [0, 4, 8], o: [1, 2] },
    { name: "anti diagonal", x: [2, 4, 6], o: [0, 1] },
  ];

  for (const { name, x, o } of cases) {
    it(`detects a win on the ${name}`, () => {
      const s = play([x[0], o[0], x[1], o[1], x[2]]);
      expect(s.winner).toBe(X);
      expect(s.draw).toBe(false);
      expect(tictactoe.activePlayers(s)).toEqual([]);
      expect(tictactoe.result(s)).toEqual({ over: true, winners: [X] });
    });
  }

  it("detects a win for the second player", () => {
    const s = play([0, 3, 1, 4, 8, 5]); // O takes middle row
    expect(s.winner).toBe(O);
    expect(tictactoe.result(s)).toEqual({ over: true, winners: [O] });
  });

  it("detects a win on the final cell rather than a draw", () => {
    // Final board X O X / O X O / O X X — X's 9th-move cell 8 completes 0-4-8.
    const s = play([0, 1, 2, 3, 4, 5, 7, 6, 8]);
    expect(s.board.every((c) => c !== null)).toBe(true);
    expect(s.winner).toBe(X);
    expect(s.draw).toBe(false);
  });
});

describe("tictactoe draw", () => {
  it("detects a full board with no winner", () => {
    // X O X / X O O / O X X
    const s = play([0, 1, 2, 4, 3, 5, 7, 6, 8]);
    expect(s.winner).toBeNull();
    expect(s.draw).toBe(true);
    expect(tictactoe.activePlayers(s)).toEqual([]);
    expect(tictactoe.result(s)).toEqual({ over: true, winners: [] });
  });
});

describe("tictactoe actionSchema", () => {
  it("accepts a valid place action", () => {
    expect(tictactoe.actionSchema.safeParse({ type: "place", cell: 8 }).success).toBe(true);
  });

  it.each([
    { type: "place", cell: 9 },
    { type: "place", cell: -1 },
    { type: "place", cell: 1.5 },
    { type: "place", cell: "4" },
    { type: "move", cell: 4 },
    {},
  ])("rejects %j", (bad) => {
    expect(tictactoe.actionSchema.safeParse(bad).success).toBe(false);
  });
});
