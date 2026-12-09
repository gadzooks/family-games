// @vitest-environment happy-dom
// The Mendicot screen, rendered from real rules states: what each player can tap, and what
// those taps send. (The rules themselves are tested in @fg/game-mendicot.)
import { mendicot } from "@fg/game-mendicot";
import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderGame, seats, Table } from "../../test/render-game";
import { MendiBoard } from ".";

type View = { phase: string; cards: string[]; trick: unknown[] };
const newTable = () => new Table(mendicot, seats(4), 3);
/** The playable cards in the hand, by accessible name. */
const playable = () => screen.queryAllByRole("button", { name: /, playable$/ });

describe("Mendicot screen", () => {
  it("only the trump maker gets the suits, and a suit tap sends it", () => {
    const table = newTable();
    const [maker] = table.active() as [string];
    const other = table.players.find((p) => p !== maker) as string;

    const watcher = renderGame(MendiBoard, table, { me: other });
    expect(watcher.container.querySelector("[data-trump-choice]")).toBeNull();
    watcher.unmount();

    const { container, actions } = renderGame(MendiBoard, table, { me: maker });
    expect(container.querySelectorAll("[data-hand] button")).toHaveLength(5);
    fireEvent.click(container.querySelector('[data-trump-choice="H"]') as Element);
    expect(actions()).toContainEqual({ type: "trump", suit: "H" });
  });

  it("on your turn: playable cards stand up, a double tap plays one", () => {
    const table = newTable().playUntil((t) => t.active()[0] === "p1" && phase(t) === "play");
    const { actions } = renderGame(MendiBoard, table);
    const cards = playable();
    expect(cards.length).toBeGreaterThan(0);
    // One tap only picks the card…
    fireEvent.click(cards[0] as Element);
    expect(actions()).toEqual([]);
    // …a second tap straight after plays it.
    fireEvent.click(cards[0] as Element);
    expect(actions()).toContainEqual({ type: "play", card: expect.any(String) });
  });

  it("Quick play sends on one tap; a read-only screen sends nothing", () => {
    const table = newTable().playUntil((t) => t.active()[0] === "p1" && phase(t) === "play");
    const quick = renderGame(MendiBoard, table, { quickPlay: true });
    const [first] = playable();
    fireEvent.click(first as Element);
    expect(quick.sendAction).toHaveBeenCalledTimes(1);
    quick.unmount();

    const viewer = renderGame(MendiBoard, table, { readOnly: true });
    for (const card of screen.getAllByRole("button", { name: /hearts|spades|clubs|diamonds/i })) {
      fireEvent.click(card);
      fireEvent.click(card);
    }
    expect(viewer.sendAction).not.toHaveBeenCalled();
  });

  it("a won trick goes on the pile, and the score card pops up when the hand ends", () => {
    const table = newTable().playUntil((t) => phase(t) === "play" && tricksDone(t) === 1);
    const screenNow = renderGame(MendiBoard, table);
    expect(screenNow.container.querySelector('[data-pile="1"]')).not.toBeNull();
    expect(screenNow.container.querySelector("[data-score-card]")).toBeNull();

    table.playUntil((t) => phase(t) === "handOver");
    screenNow.update();
    const card = screenNow.container.querySelector("[data-score-card]") as HTMLElement;
    expect(card).not.toBeNull();
    expect(within(card).getAllByRole("listitem")).toHaveLength(1);
  });
});

const phase = (t: Table) => (t.view("p1") as View).phase;
/** Tricks finished so far this hand: everyone starts with 13, none mid-trick. */
const tricksDone = (t: Table) => {
  const v = t.view("p1") as View;
  return v.trick.length === 0 ? 13 - v.cards.length : -1;
};
