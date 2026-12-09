// @vitest-environment happy-dom
// The Connect 5 screen, rendered from real rules states. (Rules: @fg/game-connect-five.)
import { connectFive } from "@fg/game-connect-five";
import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderGame, seats, Table } from "../../test/render-game";
import { ConnectFiveBoard } from ".";

type View = { cards: string[] };
const hand = (t: Table) => (t.view("p1") as View).cards;
const myTurn = (t: Table) => t.active()[0] === "p1";

/** The first seeded 2-player game where, on Asha's turn, `pred` holds. */
function tableWhere(pred: (t: Table) => boolean): Table {
  for (let seed = 1; seed < 200; seed++) {
    const t = new Table(connectFive, seats(2), seed);
    try {
      return t.playUntil((x) => myTurn(x) && pred(x), 120);
    } catch {
      // Not with this deal; try the next one.
    }
  }
  throw new Error("no seed reaches that state");
}
const lit = (c: HTMLElement) => c.querySelectorAll("[data-cell][data-lit]");
describe("Connect 5 screen", () => {
  it("picking a card lights its spaces, and tapping one plays there", () => {
    const table = new Table(connectFive, seats(2), 1);
    const { container, actions } = renderGame(ConnectFiveBoard, table);
    expect(container.querySelectorAll("[data-cell]")).toHaveLength(100);
    const plain = screen
      .getAllByRole("button", { name: /, playable$/ })
      .find((b) => !/J|Jack/.test(b.getAttribute("aria-label") ?? "")) as Element;
    fireEvent.click(plain);
    const spaces = lit(container);
    expect(spaces.length).toBeGreaterThanOrEqual(1);
    expect(spaces.length).toBeLessThanOrEqual(2);
    fireEvent.click(spaces[0] as Element);
    expect(actions()).toContainEqual({
      type: "play",
      card: expect.any(String),
      cell: Number(spaces[0]?.getAttribute("data-cell")),
    });
  });

  it("a wild Jack lights every open space but the four corners", () => {
    const table = tableWhere((t) => hand(t).some((c) => c === "DJ" || c === "CJ"));
    const { container } = renderGame(ConnectFiveBoard, table);
    fireEvent.click(screen.getAllByRole("button", { name: /\(wild\).*, playable$/ })[0] as Element);
    const open = container.querySelectorAll("[data-cell]:not([data-chip])").length;
    expect(lit(container)).toHaveLength(open - 4);
  });

  it("a one-eyed Jack asks for a chip to lift", () => {
    // Ravi needs chips down for there to be something to lift.
    const table = tableWhere(
      (t) => hand(t).some((c) => c === "HJ" || c === "SJ") && chipCount(t) >= 4,
    );
    const { container } = renderGame(ConnectFiveBoard, table);
    fireEvent.click(screen.getAllByRole("button", { name: /removes.*, playable$/ })[0] as Element);
    expect(screen.getByText(/Tap a chip/)).toBeTruthy();
    for (const cell of lit(container)) expect(cell.hasAttribute("data-chip")).toBe(true);
  });
});

const chipCount = (t: Table) =>
  Object.keys((t.view("p1") as { chips: Record<string, unknown> }).chips).length;
