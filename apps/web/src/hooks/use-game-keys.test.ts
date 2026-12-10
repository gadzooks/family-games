// @vitest-environment happy-dom
import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { UNDO_KEYS } from "../components/shortcuts-dialog";
import { gameUi, shownGames } from "../games/registry";
import { keyBindings, moveCursor, step, useGameKeys } from "./use-game-keys";

describe("step", () => {
  const items = ["a", "b", "c"];
  it("starts at the first item going right and the last going left", () => {
    expect(step(items, null, 1)).toBe("a");
    expect(step(items, null, -1)).toBe("c");
  });
  it("moves and wraps round", () => {
    expect(step(items, "a", 1)).toBe("b");
    expect(step(items, "c", 1)).toBe("a");
    expect(step(items, "a", -1)).toBe("c");
  });
  it("starts over when the highlighted item has gone", () => {
    expect(step(items, "z", 1)).toBe("a");
  });
  it("is null with nothing to pick", () => {
    expect(step([], null, 1)).toBeNull();
  });
});

describe("moveCursor", () => {
  it("moves right on → and left on ←", () => {
    let at: string | null = "b";
    const move = moveCursor(["a", "b", "c"], at, (x) => {
      at = x;
    });
    move("→");
    expect(at).toBe("c");
    move("←");
    expect(at).toBe("a");
  });
});

describe("useGameKeys", () => {
  const list = {
    roll: { keys: ["R"], does: "Roll" },
    pick: { keys: ["←", "→"], does: "Pick" },
    undo: { keys: ["U", "Esc"], does: "Undo" },
  };
  const press = (key: string) => window.dispatchEvent(new KeyboardEvent("keydown", { key }));

  it("runs the shortcut a key belongs to, telling it which printed key was pressed", () => {
    const roll = vi.fn();
    const pick = vi.fn();
    const undo = vi.fn();
    renderHook(() => useGameKeys(list, { roll, pick, undo }, true));
    press("r");
    press("ArrowLeft");
    press("d");
    press("Escape");
    press("x");
    expect(roll).toHaveBeenCalledOnce();
    expect(pick.mock.calls).toEqual([["←"], ["→"]]);
    expect(undo).toHaveBeenCalledWith("Esc");
  });

  it("does nothing while disabled", () => {
    const roll = vi.fn();
    renderHook(() => useGameKeys(list, { roll, pick: vi.fn(), undo: vi.fn() }, false));
    press("r");
    expect(roll).not.toHaveBeenCalled();
  });
});

describe("keyBindings", () => {
  it("refuses a key claimed by two shortcuts (← also answers to A)", () => {
    const clash = { pick: { keys: ["←", "→"], does: "Pick" }, attack: { keys: ["A"], does: "!" } };
    expect(() => keyBindings(clash)).toThrow(/already pick/);
  });

  it.each(shownGames.map((g) => g.id))(
    "%s: no key is claimed twice, nor taken from the room",
    (id) => {
      const keys = gameUi(id)?.shortcuts ?? {};
      expect(() =>
        keyBindings({ ...keys, ...UNDO_KEYS, help: { keys: ["H", "?"], does: "" } }),
      ).not.toThrow();
    },
  );
});
