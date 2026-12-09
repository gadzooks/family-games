// @vitest-environment happy-dom
// The Saripat screen, rendered from real rules states. (Rules: @fg/game-saripat.)
import { saripat } from "@fg/game-saripat";
import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderGame, seats, Table } from "../../test/render-game";
import { SariBoard } from ".";

afterEach(() => {
  vi.useRealTimers();
});
const phase = (t: Table) => (t.view("p1") as { phase: string }).phase;

describe("Saripat screen", () => {
  it("shows the board with every token waiting, and Roll sends a roll", () => {
    const table = new Table(saripat, seats(2), 1);
    const { container, actions } = renderGame(SariBoard, table);
    expect(container.querySelectorAll("[data-safe]")).toHaveLength(12);
    expect(container.querySelectorAll('[data-token][aria-label$="waiting"]')).toHaveLength(8);
    expect(screen.getByText("Your roll")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Roll" }));
    expect(actions()).toContainEqual({ type: "roll" });
  });

  it("after a roll, a glowing token moves on a tap", () => {
    vi.useFakeTimers();
    let table: Table | null = null;
    for (let seed = 1; seed < 100 && !table; seed++) {
      const t = new Table(saripat, seats(2), seed, { quickStart: true });
      t.act("p1", { type: "roll" });
      if (phase(t) !== "roll" && t.active()[0] === "p1") table = t;
    }
    if (!table) throw new Error("no seed gives Asha a move after her first roll");
    const { container, actions } = renderGame(SariBoard, table);
    act(() => {
      vi.advanceTimersByTime(2000); // dice land
    });
    const token = container.querySelector("[data-movable]") as Element;
    expect(token).not.toBeNull();
    fireEvent.click(token);
    expect(actions()).toContainEqual(expect.objectContaining({ type: "move", owner: "p1" }));
  });
});
