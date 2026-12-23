// @vitest-environment happy-dom
// The 5-3-2 screen, rendered from real rules states. (Rules: @fg/game-five-three-two.)
import { fiveThreeTwo } from "@fg/game-five-three-two";
import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderGame, seats, Table } from "../../test/render-game";
import { FiveBoard } from ".";

type View = { phase: string };
const phase = (t: Table, me = "p1") => (t.view(me) as View).phase;

/** The first seeded game where `p1` gets to `pred` (deals are random). */
function tableWhere(pred: (t: Table) => boolean): Table {
  for (let seed = 1; seed < 50; seed++) {
    const t = new Table(fiveThreeTwo, seats(3), seed);
    try {
      return t.playUntil(pred, 400);
    } catch {
      // This deal never got there in time; try the next one.
    }
  }
  throw new Error("no seed reaches that state");
}

afterEach(() => {
  vi.useRealTimers();
});

describe("5-3-2 screen", () => {
  it("asks before making a suit trumps; Change goes back to the four suits", () => {
    const table = new Table(fiveThreeTwo, seats(3), 1);
    const [maker] = table.active() as [string];
    const { container, actions } = renderGame(FiveBoard, table, { me: maker });

    // One suit is tagged as the best, and the action bar says why.
    expect(container.querySelectorAll("[data-suggested]")).toHaveLength(1);
    expect(screen.getByText(/looks best: \d cards?/)).toBeTruthy();

    fireEvent.click(container.querySelector('[data-trump-choice="S"]') as Element);
    expect(screen.getByText("Make Spades trumps?")).toBeTruthy();
    expect(actions()).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    expect(container.querySelectorAll("[data-trump-choice]")).toHaveLength(4);

    fireEvent.click(container.querySelector('[data-trump-choice="H"]') as Element);
    fireEvent.click(screen.getByRole("button", { name: "Yes, Hearts" }));
    expect(actions()).toContainEqual({ type: "trump", suit: "H" });
  });

  it("the puller taps a face-down card to take it", () => {
    const table = tableWhere((t) => phase(t) === "pull" && t.active()[0] === "p1");
    const { container, actions } = renderGame(FiveBoard, table);
    const down = container.querySelectorAll<HTMLButtonElement>("[data-face-down] button");
    expect(down.length).toBeGreaterThan(0);
    expect([...down].every((b) => !b.disabled)).toBe(true);
    fireEvent.click(down[down.length - 1] as Element);
    expect(actions()).toContainEqual({ type: "take", index: expect.any(Number) });
  });

  it("the last trick stays on the felt, then the score card pops up", () => {
    vi.useFakeTimers();
    const table = new Table(fiveThreeTwo, seats(3), 1).playUntil(
      (t) => phase(t) === "play" && (t.view("p1") as { log: unknown[] }).log.length > 0,
    );
    const view = renderGame(FiveBoard, table);
    table.playUntil((t) => phase(t) === "roundOver");
    view.update();
    expect(view.container.querySelector("[data-last-trick]")).not.toBeNull();
    expect(view.container.querySelector("[data-score-card]")).toBeNull();

    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(view.container.querySelector("[data-last-trick]")).toBeNull();
    expect(view.container.querySelector("[data-score-card]")).not.toBeNull();
  });

  it("a double tap plays a card on your turn", () => {
    const table = tableWhere((t) => phase(t) === "play" && t.active()[0] === "p1");
    const { actions } = renderGame(FiveBoard, table);
    const [card] = screen.getAllByRole("button", { name: /, playable$/ });
    fireEvent.click(card as Element);
    fireEvent.click(card as Element);
    expect(actions()).toContainEqual({ type: "play", card: expect.any(String) });
  });
});
