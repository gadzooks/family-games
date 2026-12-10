import { type AnyGameDefinition, createTestCtx } from "@fg/engine";
import { describe, expect, it } from "vitest";
import { games, getGame, isGameId } from "./registry";

describe("game registry", () => {
  it("keys every game by its own id", () => {
    for (const [key, game] of Object.entries(games)) expect(game.id).toBe(key);
  });

  it("looks up known games and rejects unknown ones", () => {
    expect(getGame("tictactoe")?.name).toBe("Tic-tac-toe");
    expect(getGame("qwixx")?.name).toBe("Qwixx");
    expect(getGame("badamsaat")?.name).toBe("Badam Saat");
    expect(getGame("fivethreetwo")?.name).toBe("5-3-2");
    expect(getGame("mendicot")?.name).toBe("Mendicot");
    expect(getGame("saripat")?.name).toBe("Saripat");
    expect(getGame("connectfive")?.name).toBe("Connect 5");
    expect(getGame("chess")).toBeUndefined();
    // Inherited object keys must not count as games.
    expect(isGameId("toString")).toBe(false);
  });
});

describe("every game's skipAction", () => {
  // The room plays skips (and a computer's fallback move) through act(), which parses the
  // action with the game's actionSchema first: a skip that doesn't parse would never apply.
  for (const game of Object.values(games) as AnyGameDefinition[]) {
    if (!game.skipAction) continue;
    it(`${game.id}: fits its own actionSchema throughout a game`, () => {
      const ctx = createTestCtx(3);
      const count = game.playerCounts?.[0] ?? game.minPlayers;
      const players = Array.from({ length: count }, (_, i) => `p${i}`);
      let state = game.setup(players, ctx);
      let checked = 0;
      for (let step = 0; step < 400 && !game.result(state).over; step++) {
        const p = game.activePlayers(state)[0];
        if (p === undefined) break;
        const skip = game.skipAction?.(state, p) ?? null;
        if (skip !== null) {
          expect(game.actionSchema.safeParse(skip).success).toBe(true);
          checked++;
        }
        const move = game.bot?.(state, p, "easy", ctx) ?? skip;
        if (move === null || game.validate(state, move, p) !== null) break;
        state = game.apply(state, move, p, ctx);
      }
      expect(checked).toBeGreaterThan(0);
    });
  }
});
