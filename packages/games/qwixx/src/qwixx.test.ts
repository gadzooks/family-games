import { createTestCtx, DICE_SETTLE_MS, type PlayerId } from "@fg/engine";
import { describe, expect, it } from "vitest";
import {
  type Color,
  type Dice,
  markProblem,
  type QwixxAction,
  type QwixxState,
  qwixx,
  type Sheet,
  scoreSheet,
  triangle,
} from "./qwixx";

const [A, B, C] = ["asha", "ravi", "kiran"] as const;
const ctx = createTestCtx(7);

const newGame = (players: PlayerId[] = [A, B, C]) => qwixx.setup(players, ctx);

/** Apply a legal action (fails the test if it's illegal). */
function act(s: QwixxState, by: PlayerId, action: QwixxAction): QwixxState {
  const reason = qwixx.validate(s, action, by);
  if (reason !== null) throw new Error(`${by} ${JSON.stringify(action)}: ${reason}`);
  return qwixx.apply(s, action, by, ctx);
}
const why = (s: QwixxState, by: PlayerId, action: QwixxAction) => qwixx.validate(s, action, by);

/** Active player rolls, then we force specific dice values (locked colors stay absent). */
function rolled(s: QwixxState, dice: Partial<Dice> & { w1: number; w2: number }): QwixxState {
  const after = act(s, s.seats[s.activeIndex] as PlayerId, { type: "roll" });
  const forced: Dice = { w1: dice.w1, w2: dice.w2 };
  for (const c of ["red", "yellow", "green", "blue"] as Color[]) {
    if (!s.lockedRows.includes(c)) forced[c] = dice[c] ?? 1;
  }
  return { ...after, dice: forced };
}

/** Overwrite parts of a player's sheet for test setup. */
function withSheet(
  s: QwixxState,
  p: PlayerId,
  patch: { rows?: Partial<Sheet["rows"]>; penalties?: number },
): QwixxState {
  const sheet = s.sheets[p] as Sheet;
  return {
    ...s,
    sheets: {
      ...s.sheets,
      [p]: {
        ...sheet,
        rows: { ...sheet.rows, ...patch.rows },
        penalties: patch.penalties ?? sheet.penalties,
      },
    },
  };
}

/** Everyone in `players` passes the white phase. */
const passWhite = (s: QwixxState, players: PlayerId[]) =>
  players.reduce((acc, p) => act(acc, p, { type: "passWhite" }), s);

const FIVE_RED = [2, 3, 4, 5, 6];
const FIVE_YELLOW = [2, 3, 4, 5, 6];

describe("setup and turn flow", () => {
  it("starts in the roll phase with the first seat active", () => {
    const s = newGame();
    expect(s.phase).toBe("roll");
    expect(s.dice).toBeNull();
    expect(qwixx.activePlayers(s)).toEqual([A]);
    expect(why(s, B, { type: "roll" })).toMatch(/not your turn/);
  });

  it("rejects 1 or 6 players", () => {
    expect(() => qwixx.setup([A], ctx)).toThrow();
    expect(() => qwixx.setup(["1", "2", "3", "4", "5", "6"], ctx)).toThrow();
  });

  it("rolls six dice in [1,6] and moves to the white phase for everyone", () => {
    const s = act(newGame(), A, { type: "roll" });
    expect(s.phase).toBe("white");
    const d = s.dice as Dice;
    for (const v of [d.w1, d.w2, d.red, d.yellow, d.green, d.blue]) {
      expect(v).toBeGreaterThanOrEqual(1);
      expect(v).toBeLessThanOrEqual(6);
    }
    expect(qwixx.activePlayers(s)).toEqual([A, B, C]);
  });

  it("each player acts once in the white phase; color phase waits for everyone", () => {
    let s = rolled(newGame(), { w1: 3, w2: 4 });
    s = act(s, B, { type: "markWhite", color: "red" });
    expect(why(s, B, { type: "passWhite" })).toMatch(/already/);
    expect(why(s, A, { type: "passColor" })).toMatch(/Wait until everyone/);
    expect(qwixx.activePlayers(s)).toEqual([A, C]);
    s = passWhite(s, [A, C]);
    expect(s.phase).toBe("color");
    expect(qwixx.activePlayers(s)).toEqual([A]);
    expect(why(s, B, { type: "passColor" })).toMatch(/Only the player who rolled/);
  });

  it("passes the dice clockwise after the color phase", () => {
    let s = rolled(newGame(), { w1: 3, w2: 4 });
    s = passWhite(s, [A, B, C]);
    s = act(s, A, { type: "passColor" });
    expect(s.phase).toBe("roll");
    expect(qwixx.activePlayers(s)).toEqual([B]);
  });

  it("does not mutate the previous state", () => {
    const s = rolled(newGame(), { w1: 3, w2: 4 });
    const before = JSON.parse(JSON.stringify(s));
    act(s, A, { type: "markWhite", color: "red" });
    expect(s).toEqual(before);
  });
});

describe("marking left to right", () => {
  it("allows skipping numbers, but skipped numbers can never be marked later", () => {
    let s = rolled(newGame(), { w1: 3, w2: 4 }); // white sum 7
    s = act(s, A, { type: "markWhite", color: "red" });
    expect(s.sheets[A]?.rows.red).toEqual([7]);
    for (const n of [2, 3, 4, 5, 6, 7])
      expect(markProblem(s, A, "red", n)).toMatch(/left to right/);
    for (const n of [8, 9, 10, 11]) expect(markProblem(s, A, "red", n)).toBeNull();
  });

  it("applies the same order to marks across both phases of one turn", () => {
    let s = rolled(newGame(), { w1: 4, w2: 5, red: 1 }); // white 9; color options 4+1=5, 5+1=6
    s = act(s, A, { type: "markWhite", color: "red" });
    s = passWhite(s, [B, C]);
    expect(why(s, A, { type: "markColor", color: "red", white: 0 })).toMatch(/left to right/);
  });

  it("green and blue run from 12 down to 2", () => {
    let s = rolled(newGame(), { w1: 3, w2: 4 }); // 7
    s = act(s, A, { type: "markWhite", color: "green" });
    expect(markProblem(s, A, "green", 8)).toMatch(/left to right/);
    expect(markProblem(s, A, "green", 12)).toMatch(/left to right/);
    expect(markProblem(s, A, "green", 6)).toBeNull();
    expect(markProblem(s, A, "blue", 12)).toBeNull(); // first cell of an empty descending row
    expect(markProblem(s, A, "red", 2)).toBeNull(); // first cell of an empty ascending row
  });

  it("uses one white die plus the matching colored die in the color phase", () => {
    let s = rolled(newGame(), { w1: 1, w2: 6, blue: 5 }); // blue options: 1+5=6, 6+5=11
    s = passWhite(s, [A, B, C]);
    s = act(s, A, { type: "markColor", color: "blue", white: 1 });
    expect(s.sheets[A]?.rows.blue).toEqual([11]);
    expect(s.phase).toBe("roll"); // a color mark ends the turn
  });
});

describe("locking", () => {
  it("the last number needs at least 5 prior marks in that row", () => {
    let s = withSheet(newGame(), A, { rows: { red: [2, 3, 4, 5] } });
    s = rolled(s, { w1: 6, w2: 6 });
    expect(why(s, A, { type: "markWhite", color: "red" })).toMatch(/need 5 marks/);
    s = withSheet(s, A, { rows: { red: FIVE_RED } });
    expect(why(s, A, { type: "markWhite", color: "red" })).toBeNull();
  });

  it("a lock closes the row, removes its die and counts as an extra mark", () => {
    let s = withSheet(newGame(), A, { rows: { red: FIVE_RED } });
    s = rolled(s, { w1: 6, w2: 6 });
    s = act(s, A, { type: "markWhite", color: "red" });
    expect(s.lockedRows).toEqual([]); // white-phase locks wait for the phase to end
    s = passWhite(s, [B, C]);
    expect(s.lockedRows).toEqual(["red"]);
    const sheet = s.sheets[A] as Sheet;
    expect(sheet.locks.red).toBe(true);
    expect(sheet.rows.red).toHaveLength(6);
    expect(scoreSheet(sheet).rows.red).toBe(triangle(7)); // 6 marks + lock = 28
  });

  it("two players can lock the same row in the same white phase", () => {
    let s = withSheet(newGame(), A, { rows: { red: FIVE_RED } });
    s = withSheet(s, B, { rows: { red: [3, 5, 7, 9, 11] } });
    s = rolled(s, { w1: 6, w2: 6 });
    s = act(s, B, { type: "markWhite", color: "red" });
    expect(why(s, A, { type: "markWhite", color: "red" })).toBeNull(); // still open mid-phase
    s = act(s, A, { type: "markWhite", color: "red" });
    s = act(s, C, { type: "passWhite" });
    expect(s.lockedRows).toEqual(["red"]);
    expect(s.sheets[A]?.locks.red).toBe(true);
    expect(s.sheets[B]?.locks.red).toBe(true);
    expect(s.sheets[C]?.locks.red).toBe(false);
  });

  it("a row locked in the white phase is closed for that turn's color phase", () => {
    let s = withSheet(newGame(), B, { rows: { red: FIVE_RED } });
    s = rolled(s, { w1: 6, w2: 6, red: 2 });
    s = act(s, B, { type: "markWhite", color: "red" });
    s = passWhite(s, [A, C]);
    expect(why(s, A, { type: "markColor", color: "red", white: 0 })).toMatch(/locked/);
  });

  it("a locked color's die is not rolled and its row can't be marked", () => {
    let s: QwixxState = { ...newGame(), lockedRows: ["red"] };
    s = act(s, A, { type: "roll" });
    expect(s.dice).not.toHaveProperty("red");
    expect(Object.keys(s.dice as Dice).sort()).toEqual(["blue", "green", "w1", "w2", "yellow"]);
    expect(why(s, A, { type: "markWhite", color: "red" })).toMatch(/locked/);
    s = passWhite(s, [A, B, C]);
    expect(why(s, A, { type: "markColor", color: "red", white: 0 })).toMatch(/out of the game/);
  });

  it("a color-phase lock applies immediately", () => {
    let s = withSheet(newGame(), A, { rows: { yellow: FIVE_YELLOW } });
    s = rolled(s, { w1: 6, w2: 1, yellow: 6 });
    s = passWhite(s, [A, B, C]);
    s = act(s, A, { type: "markColor", color: "yellow", white: 0 });
    expect(s.lockedRows).toEqual(["yellow"]);
    expect(s.sheets[A]?.locks.yellow).toBe(true);
  });
});

describe("penalties", () => {
  it("the active player takes one when they mark nothing in either phase", () => {
    let s = rolled(newGame(), { w1: 3, w2: 4 });
    s = passWhite(s, [A, B, C]);
    s = act(s, A, { type: "passColor" });
    expect(s.sheets[A]?.penalties).toBe(1);
  });

  it("no penalty if the active player marked in the white phase only", () => {
    let s = rolled(newGame(), { w1: 3, w2: 4 });
    s = act(s, A, { type: "markWhite", color: "red" });
    s = passWhite(s, [B, C]);
    s = act(s, A, { type: "passColor" });
    expect(s.sheets[A]?.penalties).toBe(0);
  });

  it("no penalty if the active player marked in the color phase only", () => {
    let s = rolled(newGame(), { w1: 3, w2: 4, green: 2 });
    s = passWhite(s, [A, B, C]);
    s = act(s, A, { type: "markColor", color: "green", white: 0 });
    expect(s.sheets[A]?.penalties).toBe(0);
  });

  it("non-active players never take penalties", () => {
    let s = newGame();
    for (let turn = 0; turn < 3; turn++) {
      const active = s.seats[s.activeIndex] as PlayerId;
      s = rolled(s, { w1: 3, w2: 4 });
      s = passWhite(s, [A, B, C]);
      s = act(s, active, { type: "passColor" });
    }
    // Each player was active exactly once and passed everything.
    expect([A, B, C].map((p) => s.sheets[p]?.penalties)).toEqual([1, 1, 1]);
    let t = rolled(s, { w1: 3, w2: 4 }); // A active again
    t = passWhite(t, [A, B, C]);
    t = act(t, A, { type: "passColor" });
    expect([A, B, C].map((p) => t.sheets[p]?.penalties)).toEqual([2, 1, 1]);
  });
});

describe("end of game", () => {
  it("ends when a player takes their 4th penalty", () => {
    let s = withSheet(newGame(), A, { penalties: 2 });
    s = rolled(s, { w1: 3, w2: 4 });
    s = passWhite(s, [A, B, C]);
    s = act(s, A, { type: "passColor" });
    expect(s.phase).toBe("roll"); // 3 penalties: still going
    s = { ...s, activeIndex: 0 }; // skip B's and C's turns: give A the dice again
    s = rolled(s, { w1: 3, w2: 4 });
    s = passWhite(s, [A, B, C]);
    s = act(s, A, { type: "passColor" });
    expect(s.sheets[A]?.penalties).toBe(4);
    expect(s.phase).toBe("over");
    expect(qwixx.activePlayers(s)).toEqual([]);
    expect(why(s, B, { type: "roll" })).toMatch(/over/);
  });

  it("ends when a second row is locked", () => {
    let s: QwixxState = {
      ...withSheet(newGame(), A, { rows: { yellow: FIVE_YELLOW } }),
      lockedRows: ["blue"],
    };
    s = rolled(s, { w1: 6, w2: 6 });
    s = act(s, A, { type: "markWhite", color: "yellow" });
    s = passWhite(s, [B, C]);
    expect(s.lockedRows).toEqual(["blue", "yellow"]);
    expect(s.phase).toBe("color"); // the roll is resolved fully before the game ends
    s = act(s, A, { type: "passColor" });
    expect(s.phase).toBe("over");
  });

  it("ends when two rows are locked in the same roll", () => {
    let s = withSheet(newGame(), B, { rows: { red: FIVE_RED } });
    s = withSheet(s, C, { rows: { yellow: FIVE_YELLOW } });
    s = rolled(s, { w1: 6, w2: 6 });
    s = act(s, B, { type: "markWhite", color: "red" });
    s = act(s, C, { type: "markWhite", color: "yellow" });
    s = act(s, A, { type: "passWhite" });
    expect(s.lockedRows.sort()).toEqual(["red", "yellow"]);
    s = act(s, A, { type: "passColor" });
    expect(s.phase).toBe("over");
  });

  it("one locked row is not enough", () => {
    let s = withSheet(newGame(), B, { rows: { red: FIVE_RED } });
    s = rolled(s, { w1: 6, w2: 6 });
    s = act(s, B, { type: "markWhite", color: "red" });
    s = passWhite(s, [A, C]);
    s = act(s, A, { type: "passColor" });
    expect(s.phase).toBe("roll");
  });
});

describe("scoring", () => {
  it("follows the triangle table", () => {
    expect(Array.from({ length: 12 }, (_, i) => triangle(i + 1))).toEqual([
      1, 3, 6, 10, 15, 21, 28, 36, 45, 55, 66, 78,
    ]);
    expect(triangle(0)).toBe(0);
  });

  it("sums rows and subtracts 5 per penalty", () => {
    const sheet: Sheet = {
      rows: { red: [2, 4, 6], yellow: [], green: [12, 11], blue: [10, 8, 6, 5, 4, 3] },
      locks: { red: false, yellow: false, green: false, blue: true },
      penalties: 2,
    };
    // red 3 → 6, yellow 0, green 2 → 3, blue 6 + lock = 7 → 28; penalties −10.
    expect(scoreSheet(sheet)).toEqual({
      rows: { red: 6, yellow: 0, green: 3, blue: 28 },
      penalties: -10,
      total: 27,
    });
  });

  it("reports scores and shared wins at the end", () => {
    let s = withSheet(newGame([A, B]), A, { rows: { red: [2] }, penalties: 3 });
    s = withSheet(s, B, { rows: { red: [2] } });
    s = rolled(s, { w1: 1, w2: 1 });
    s = passWhite(s, [A, B]);
    s = act(s, A, { type: "passColor" }); // A's 4th penalty ends the game
    expect(qwixx.result(s)).toEqual({ over: true, scores: { [A]: -19, [B]: 1 }, winners: [B] });

    const tied = withSheet(s, A, { penalties: 0 });
    expect(qwixx.result(tied).winners).toEqual([A, B]);
  });
});

describe("skipAction", () => {
  it("rolls for an absent active player, otherwise passes", () => {
    const s = newGame();
    expect(qwixx.skipAction?.(s, A)).toEqual({ type: "roll" });
    expect(qwixx.skipAction?.(s, B)).toBeNull(); // not B's turn to do anything
    const w = rolled(s, { w1: 3, w2: 4 });
    expect(qwixx.skipAction?.(w, B)).toEqual({ type: "passWhite" });
    const c = passWhite(w, [A, B, C]);
    expect(qwixx.skipAction?.(c, A)).toEqual({ type: "passColor" });
  });
});

describe("actionSchema", () => {
  it("accepts every action shape and rejects junk", () => {
    const ok = (a: unknown) => qwixx.actionSchema.safeParse(a).success;
    expect(ok({ type: "roll" })).toBe(true);
    expect(ok({ type: "markWhite", color: "blue" })).toBe(true);
    expect(ok({ type: "markColor", color: "red", white: 1 })).toBe(true);
    expect(ok({ type: "markColor", color: "red", white: 2 })).toBe(false);
    expect(ok({ type: "markWhite", color: "purple" })).toBe(false);
    expect(ok({ type: "dance" })).toBe(false);
  });
});

describe("bot pacing", () => {
  it("computers wait for a fresh roll to land, and only then", () => {
    const s = newGame();
    const r = act(s, A, { type: "roll" });
    expect(qwixx.botPauseMs?.(s, r)).toBe(DICE_SETTLE_MS);
    const passed = act(r, B, { type: "passWhite" });
    expect(qwixx.botPauseMs?.(r, passed)).toBe(0);
  });
});
