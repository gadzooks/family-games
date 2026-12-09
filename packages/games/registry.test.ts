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
