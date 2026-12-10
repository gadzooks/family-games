import { createTestCtx, DICE_SETTLE_MS, type GameCtx } from "@fg/engine";
import { describe, expect, it } from "vitest";
import {
  ARM_LEN,
  CENTRE,
  cellAt,
  type Die,
  saripat as game,
  HOME,
  isSafe,
  LOOP,
  legalMoves,
  loopCell,
  loopIndex,
  OFF,
  SAFE_SQUARES,
  type SariAction,
  type SariOptions,
  type SariState,
} from "./saripat";

const ctx = createTestCtx(7);

/** A fresh game, with tokens placed by hand: `at[player]` = positions of tokens 0–3. */
function position(
  players: string[],
  at: Record<string, number[]> = {},
  options: Partial<SariOptions> = {},
): SariState {
  const s = game.setup(players, ctx, {
    quickStart: false,
    mustCapture: false,
    partners: false,
    ...options,
  });
  const tokens = { ...s.tokens };
  for (const [p, list] of Object.entries(at)) {
    tokens[p] = list.map((a) => ({ at: a, captured: false }));
  }
  return { ...s, tokens };
}

/** Put dice on the table for the player whose turn it is, without rolling. */
const withDice = (s: SariState, a: number, b: number): SariState => ({
  ...s,
  phase: "move",
  dice: [a, b],
  used: [false, false],
});

/** A ctx whose dice come out as given (each die = 1 + floor(r × 6)). */
function riggedCtx(...faces: number[]): GameCtx {
  let i = 0;
  return { now: 0, random: () => ((faces[i++ % faces.length] as number) - 0.5) / 6 };
}

function act(s: SariState, by: string, action: SariAction): SariState {
  const reason = game.validate(s, action, by);
  if (reason) throw new Error(`${by} ${JSON.stringify(action)}: ${reason}`);
  return game.apply(s, action, by, ctx);
}
const move = (s: SariState, by: string, token: number, die: Die, owner = by) =>
  act(s, by, { type: "move", owner, token, die });

describe("board geometry", () => {
  it("has a 68-square loop of distinct, edge-adjacent cells (corners of the centre aside)", () => {
    const cells = Array.from({ length: LOOP }, (_, i) => loopCell(i));
    expect(new Set(cells.map((c) => `${c.r},${c.c}`)).size).toBe(LOOP);
    for (let i = 0; i < LOOP; i++) {
      const a = cells[i] as { r: number; c: number };
      const b = cells[(i + 1) % LOOP] as { r: number; c: number };
      const d = Math.abs(a.r - b.r) + Math.abs(a.c - b.c);
      // Neighbours along the track touch by an edge, or by a corner where the track turns
      // round the centre from one arm into the next.
      expect(d === 1 || (d === 2 && a.r !== b.r && a.c !== b.c)).toBe(true);
      for (const c of [a.r, a.c]) expect(c >= 0 && c <= 18).toBe(true);
    }
  });

  it("marks 12 safe squares: each arm's tip and the 4th from the end of each side", () => {
    expect(SAFE_SQUARES).toHaveLength(12);
    expect(SAFE_SQUARES.slice(0, 3)).toEqual([4, 8, 12]);
    expect(loopCell(8)).toEqual({ r: 18, c: 9 }); // bottom arm's tip
  });

  it("each arm's path enters past its own tip, goes round and up its middle column", () => {
    for (const arm of [0, 1, 2, 3]) {
      expect(loopIndex(arm, 0)).toBe(ARM_LEN * arm + 9);
      expect(loopIndex(arm, LOOP - 1)).toBe(ARM_LEN * arm + 8); // ends at its own tip
      expect(cellAt(arm, HOME)).toEqual(CENTRE);
      const firstHome = cellAt(arm, LOOP) as { r: number; c: number };
      const lastHome = cellAt(arm, HOME - 1) as { r: number; c: number };
      // The home column runs from beside the tip to beside the centre.
      expect([firstHome.r, firstHome.c]).toContain(9);
      expect(Math.abs(lastHome.r - 9) + Math.abs(lastHome.c - 9)).toBe(2);
    }
    expect(cellAt(0, OFF)).toBeNull();
    expect(cellAt(0, 0)).toEqual({ r: 18, c: 10 });
  });

  it("seats 2 players opposite, 3 and 4 round the board", () => {
    expect(game.setup(["a", "b"], ctx).arms).toEqual([0, 2]);
    expect(game.setup(["a", "b", "c"], ctx).arms).toEqual([0, 1, 2]);
    expect(game.setup(["a", "b", "c", "d"], ctx).arms).toEqual([0, 1, 2, 3]);
  });
});

describe("entering", () => {
  it("needs a double six, which uses both dice", () => {
    const s = position(["a", "b"]);
    expect(legalMoves(withDice(s, 6, 5))).toEqual([]);
    const six = withDice(s, 6, 6);
    expect(legalMoves(six).map((m) => [m.token, m.die])).toEqual([
      [0, 0],
      [1, 0],
      [2, 0],
      [3, 0],
    ]);
    const after = move(six, "a", 2, 0);
    expect(after.tokens.a?.[2]?.at).toBe(0);
    expect(after.turn).toBe(1); // both dice used: b's turn
  });

  it("with Quick start, any 6 enters using that die", () => {
    const s = withDice(position(["a", "b"], {}, { quickStart: true }), 3, 6);
    expect(legalMoves(s).every((m) => m.die === 1)).toBe(true);
    const after = move(s, "a", 0, 1);
    expect(after.tokens.a?.[0]?.at).toBe(0);
    // The 3 is still to use, now on the token just entered.
    expect(after.phase).toBe("move");
    expect(move(after, "a", 0, 0).tokens.a?.[0]?.at).toBe(3);
  });

  it("refuses a token in without the right roll, saying why", () => {
    const s = withDice(position(["a", "b"], { a: [OFF, 10, OFF, OFF] }), 6, 2);
    expect(game.validate(s, { type: "move", owner: "a", token: 0, die: 0 }, "a")).toMatch(
      /double six/,
    );
  });
});

describe("moving", () => {
  it("uses each die on any token, in either order, the same token twice if wanted", () => {
    const s = withDice(position(["a", "b"], { a: [10, 20, OFF, OFF] }), 3, 5);
    const one = move(s, "a", 0, 1); // 5 first
    expect(one.tokens.a?.[0]?.at).toBe(15);
    expect(one.phase).toBe("move");
    const two = move(one, "a", 0, 0);
    expect(two.tokens.a?.[0]?.at).toBe(18);
    expect(two.turn).toBe(1);
    expect(two.phase).toBe("roll");
  });

  it("goes from the loop up the home column and needs the exact count to finish", () => {
    const s = withDice(position(["a", "b"], { a: [66, 72, HOME, HOME] }), 4, 6);
    const moves = legalMoves(s);
    expect(moves).toContainEqual({ owner: "a", token: 0, die: 0, to: 70 });
    expect(moves).toContainEqual({ owner: "a", token: 0, die: 1, to: 72 });
    expect(moves.some((m) => m.token === 1)).toBe(false); // 72 + 4 or 6 overshoots
    const s2 = withDice(position(["a", "b"], { a: [72, HOME, HOME, HOME] }), 3, 1);
    const won = move(s2, "a", 0, 0);
    expect(won.phase).toBe("over");
    expect(won.winners).toEqual(["a"]);
    expect(game.result(won)).toMatchObject({ over: true, winners: ["a"], scores: { a: 4, b: 0 } });
  });

  it("loses dice it can't use and passes the turn by itself", () => {
    const s = position(["a", "b"]); // everyone off the board
    const after = game.apply(s, { type: "roll" }, "a", riggedCtx(2, 5));
    expect(after.turn).toBe(1);
    expect(after.phase).toBe("roll");
    expect(after.log.at(-1)).toEqual({ t: "lost", by: "a", dice: [2, 5] });
  });

  it("keeps the other die after one is used, then passes when nothing fits", () => {
    const s = withDice(position(["a", "b"], { a: [66, HOME, HOME, HOME] }), 6, 2);
    const one = move(s, "a", 0, 0);
    expect(one.tokens.a?.[0]?.at).toBe(72);
    expect(one.phase).toBe("move");
    expect(legalMoves(one)).toEqual([{ owner: "a", token: 0, die: 1, to: 74 }]);
    const two = move(one, "a", 0, 1);
    expect(two.turn).toBe(1);
  });
});

describe("captures", () => {
  it("landing on another player's token sends it off the board", () => {
    // a (arm 0) at step 3 → loop index 12 is safe, so use step 5 → loop 14.
    // b (arm 2) is on loop 14 when its step is (14 - (34 + 9) + 68) % 68 = 39.
    const s = withDice(
      position(["a", "b"], { a: [3, OFF, OFF, OFF], b: [39, OFF, OFF, OFF] }),
      2,
      1,
    );
    expect(loopIndex(0, 5)).toBe(loopIndex(2, 39));
    const after = move(s, "a", 0, 0);
    expect(after.tokens.b?.[0]?.at).toBe(OFF);
    expect(after.tokens.a?.[0]).toEqual({ at: 5, captured: true });
    expect(after.log.at(-1)).toEqual({
      t: "capture",
      by: "a",
      victims: [{ owner: "b", token: 0 }],
    });
  });

  it("never on a safe square", () => {
    // Loop 12 (safe): a at step 3, b at (12 - 43 + 68) % 68 = 37.
    expect(isSafe(loopIndex(0, 3))).toBe(true);
    const s = withDice(
      position(["a", "b"], { a: [1, OFF, OFF, OFF], b: [37, OFF, OFF, OFF] }),
      2,
      1,
    );
    const after = move(s, "a", 0, 0);
    expect(after.tokens.b?.[0]?.at).toBe(37);
  });

  it("own tokens share a square", () => {
    const s = withDice(position(["a", "b"], { a: [5, 7, OFF, OFF] }), 2, 1);
    const after = move(s, "a", 0, 0);
    expect(after.tokens.a?.map((t) => t.at).slice(0, 2)).toEqual([7, 7]);
  });

  it("a token entering on an enemy captures it", () => {
    // a's entry square is loop 9; b (arm 2) is there at step (9 - 43 + 68) % 68 = 34.
    const s = withDice(position(["a", "b"], { b: [34, OFF, OFF, OFF] }), 6, 6);
    const after = move(s, "a", 0, 0);
    expect(after.tokens.b?.[0]?.at).toBe(OFF);
  });
});

describe("Must capture", () => {
  it("a token that hasn't captured goes round again instead of turning for home", () => {
    const s = withDice(
      position(["a", "b"], { a: [65, OFF, OFF, OFF] }, { mustCapture: true }),
      5,
      1,
    );
    const after = move(s, "a", 0, 0);
    expect(after.tokens.a?.[0]?.at).toBe(2); // 70 → round to 2
  });

  it("once it has captured, it may go home", () => {
    const s = withDice(position(["a", "b"], {}, { mustCapture: true }), 5, 1);
    const tokens = { ...s.tokens, a: [{ at: 65, captured: true }, ...(s.tokens.a ?? []).slice(1)] };
    const after = move({ ...s, tokens }, "a", 0, 0);
    expect(after.tokens.a?.[0]?.at).toBe(70);
  });
});

describe("partners", () => {
  const four = ["a", "b", "c", "d"];

  it("only with 4 players", () => {
    expect(
      game.setup(["a", "b", "c"], ctx, { quickStart: false, mustCapture: false, partners: true })
        .options.partners,
    ).toBe(false);
    expect(position(four, {}, { partners: true }).options.partners).toBe(true);
  });

  it("partners don't capture each other", () => {
    // a (arm 0) and c (arm 2) are partners; c on loop 14 at step 39.
    const s = withDice(
      position(four, { a: [3, OFF, OFF, OFF], c: [39, OFF, OFF, OFF] }, { partners: true }),
      2,
      1,
    );
    const after = move(s, "a", 0, 0);
    expect(after.tokens.c?.[0]?.at).toBe(39);
  });

  it("a finished player moves their partner's tokens, and the team wins together", () => {
    const s = withDice(
      position(
        four,
        { a: [HOME, HOME, HOME, HOME], c: [73, HOME, HOME, HOME] },
        { partners: true },
      ),
      2,
      4,
    );
    expect(legalMoves(s).every((m) => m.owner === "c")).toBe(true);
    expect(game.validate(s, { type: "move", owner: "a", token: 0, die: 0 }, "a")).toMatch(
      /can't move/,
    );
    const won = move(s, "a", 0, 0, "c");
    expect(won.phase).toBe("over");
    expect(won.winners).toEqual(["a", "c"]);
  });
});

describe("turns, options and views", () => {
  it("only the player on turn rolls, once, then must move", () => {
    const s = position(["a", "b"], { a: [10, OFF, OFF, OFF] });
    expect(game.validate(s, { type: "roll" }, "b")).toMatch(/not your turn/);
    expect(game.validate(s, { type: "move", owner: "a", token: 0, die: 0 }, "a")).toMatch(/Roll/);
    const rolled = game.apply(s, { type: "roll" }, "a", riggedCtx(3, 4));
    expect(rolled.dice).toEqual([3, 4]);
    expect(game.validate(rolled, { type: "roll" }, "a")).toMatch(/Move/);
  });

  it("options default off and reject junk", () => {
    expect(game.optionsSchema?.parse({})).toEqual({
      quickStart: false,
      mustCapture: false,
      partners: false,
    });
    expect(game.optionsSchema?.safeParse({ quickStart: "yes" }).success).toBe(false);
  });

  it("everyone sees the same view", () => {
    const s = position(["a", "b"], { a: [10, OFF, OFF, OFF] });
    expect(game.viewFor(s, "a")).toEqual(game.viewFor(s, "b"));
  });

  it("skipAction rolls or makes the first legal move for an absent player", () => {
    const s = position(["a", "b"], { a: [10, OFF, OFF, OFF] });
    expect(game.skipAction?.(s, "a")).toEqual({ type: "roll" });
    expect(game.skipAction?.(withDice(s, 2, 3), "a")).toEqual({
      type: "move",
      owner: "a",
      token: 0,
      die: 0,
    });
    expect(game.skipAction?.(s, "b")).toBeNull();
  });

  it("never mutates the state it's given", () => {
    const s = withDice(
      position(["a", "b"], { a: [3, OFF, OFF, OFF], b: [39, OFF, OFF, OFF] }),
      2,
      1,
    );
    const copy = JSON.parse(JSON.stringify(s));
    move(s, "a", 0, 0);
    game.apply(position(["a", "b"]), { type: "roll" }, "a", ctx);
    expect(s).toEqual(copy);
  });

  it("random games with both players always moving legally finish", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const c = createTestCtx(seed);
      let s = game.setup(["a", "b", "c"], c, {
        quickStart: seed % 2 === 0,
        mustCapture: seed % 3 === 0,
        partners: false,
      });
      for (let step = 0; s.phase !== "over"; step++) {
        if (step > 20_000) throw new Error(`seed ${seed} didn't finish`);
        const p = s.seats[s.turn] as string;
        const moves = legalMoves(s);
        const m = moves[Math.floor(c.random() * moves.length)];
        const action: SariAction =
          s.phase === "roll" || !m
            ? { type: "roll" }
            : { type: "move", owner: m.owner, token: m.token, die: m.die };
        expect(game.validate(s, action, p)).toBeNull();
        s = game.apply(s, action, p, c);
      }
      expect(s.winners).toHaveLength(1);
    }
  });
});

describe("bot pacing", () => {
  it("computers wait for a fresh roll to land, and only then", () => {
    // Quick start: a 6 enters, so most first rolls have a move.
    const s = game.setup(["a", "b"], ctx, game.optionsSchema?.parse({ quickStart: true }));
    const who = game.activePlayers(s)[0] as string;
    expect(game.validate(s, { type: "roll" }, who)).toBeNull();
    // A roll with no legal move is lost at once (dice back to null): nothing to wait for.
    const kept = Array.from({ length: 30 }, (_, seed) =>
      game.apply(s, { type: "roll" }, who, createTestCtx(seed)),
    ).find((r) => r.dice !== null);
    if (!kept) throw new Error("expected a roll with a legal move in 30 seeds");
    expect(game.botPauseMs?.(s, kept)).toBe(DICE_SETTLE_MS);
    expect(game.botPauseMs?.(s, { ...kept, dice: null })).toBe(0);
    expect(game.botPauseMs?.(kept, kept)).toBe(0);
  });
});
