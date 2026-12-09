// @vitest-environment happy-dom
// The Qwixx screen, rendered from real rules states. (Rules: @fg/game-qwixx.)
import { qwixx } from "@fg/game-qwixx";
import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useRoom } from "../../store/room";
import { renderGame, seats, Table } from "../../test/render-game";
import { QwixxBoard } from ".";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

/** Asha has rolled; the dice have landed on screen. Returns the white-dice sum. */
function rolled(opts: Parameters<typeof renderGame>[2] = {}) {
  const table = new Table(qwixx, seats(2), 4).act("p1", { type: "roll" });
  const screenNow = renderGame(QwixxBoard, table, opts);
  act(() => {
    vi.advanceTimersByTime(5000); // let the dice tumble and land
  });
  const sum = Number(screen.getByText(/White dice: \d+/).textContent?.match(/\d+/)?.[0]);
  return { ...screenNow, sum };
}
const mySheet = (c: HTMLElement) => within(c.querySelector('[data-sheet="mine"]') as HTMLElement);
/** First row whose `sum` cell is open (2 and 12 are the last cell of two rows). */
const rowFor = (sum: number) => (sum === 12 ? "green" : "red");

describe("Qwixx screen", () => {
  it("the roller gets Roll the dice, and it sends a roll", () => {
    const table = new Table(qwixx, seats(2), 4);
    const { actions } = renderGame(QwixxBoard, table);
    fireEvent.click(screen.getByRole("button", { name: /Roll the dice/ }));
    expect(actions()).toContainEqual({ type: "roll" });
  });

  it("tap selects, re-tap and Change deselect, Confirm crosses off", () => {
    const { container, actions, sum } = rolled();
    const row = rowFor(sum);
    const cell = mySheet(container).getByRole("button", { name: `${row} ${sum}, available` });

    fireEvent.click(cell);
    expect(cell.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText(`Cross off ${sum} in ${row}?`)).toBeTruthy();
    fireEvent.click(cell);
    expect(cell.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(cell);
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    expect(screen.getByRole("button", { name: /^Pass/ })).toBeTruthy();
    expect(actions()).toEqual([]);

    fireEvent.click(cell);
    fireEvent.click(screen.getByRole("button", { name: `✓ Cross off ${sum}` }));
    expect(actions()).toContainEqual(expect.objectContaining({ type: "markWhite", color: row }));
  });

  it("tapping a number that isn't the sum explains why", () => {
    const { container, sum } = rolled();
    const wrong = sum === 7 ? 8 : 7;
    fireEvent.click(mySheet(container).getByRole("button", { name: `red ${wrong}` }));
    expect(useRoom.getState().toast?.message).toBe(
      `White dice show ${sum} — tap a highlighted ${sum}, or Pass`,
    );
  });

  it("Quick play crosses off on one tap; read-only sends nothing", () => {
    const quick = rolled({ quickPlay: true });
    const row = rowFor(quick.sum);
    fireEvent.click(
      mySheet(quick.container).getByRole("button", { name: `${row} ${quick.sum}, available` }),
    );
    expect(quick.actions()).toContainEqual(
      expect.objectContaining({ type: "markWhite", color: row }),
    );
    quick.unmount();

    const viewer = rolled({ readOnly: true });
    for (const b of mySheet(viewer.container).queryAllByRole("button")) fireEvent.click(b);
    expect(viewer.sendAction).not.toHaveBeenCalled();
    expect((screen.getByRole("button", { name: /^Pass/ }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });
});
