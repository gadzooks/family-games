// @vitest-environment happy-dom
// The Badam Saat screen, rendered from real rules states. (Rules: @fg/game-badam-saat.)
import { badamSaat } from "@fg/game-badam-saat";
import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderGame, seats, Table } from "../../test/render-game";
import { BadamBoard } from ".";

type View = { phase: string; hand: string[] };
const playable = () => screen.queryAllByRole("button", { name: /, playable$/ });

/** The first seeded game where `pred` comes true (deals are random). */
function tableWhere(pred: (t: Table) => boolean): Table {
  for (let seed = 1; seed < 50; seed++) {
    const t = new Table(badamSaat, seats(3), seed);
    try {
      return t.playUntil(pred, 200);
    } catch {
      // Not with this deal; try the next one.
    }
  }
  throw new Error("no seed reaches that state");
}
const myTurn = (t: Table) => (t.view("p1") as View).phase === "play" && t.active()[0] === "p1";

describe("Badam Saat screen", () => {
  it("the 7♥ holder is told to start, and a double tap opens the round", () => {
    const table = new Table(badamSaat, seats(3), 1);
    const [opener] = table.active() as [string];
    const others = table.players.filter((p) => p !== opener);

    const other = renderGame(BadamBoard, table, { me: others[0] });
    expect(screen.queryByText("You start with 7♥!")).toBeNull();
    other.unmount();

    const { actions } = renderGame(BadamBoard, table, { me: opener });
    expect(screen.getByText("You start with 7♥!")).toBeTruthy();
    // Only the 7♥ can open.
    expect(playable().map((b) => b.getAttribute("aria-label"))).toEqual([
      expect.stringMatching(/^7 of hearts/),
    ]);
    const seven = playable()[0] as Element;
    fireEvent.click(seven);
    fireEvent.click(seven);
    expect(actions()).toContainEqual({ type: "play", card: "H7" });
  });

  it("Pass shows only when nothing in your hand fits", () => {
    const stuck = tableWhere(
      (t) => myTurn(t) && t.def.validate(t.state, { type: "pass" }, "p1") === null,
    );
    const a = renderGame(BadamBoard, stuck);
    expect(playable()).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Pass" }));
    expect(a.actions()).toContainEqual({ type: "pass" });
    a.unmount();

    const able = tableWhere(
      (t) => myTurn(t) && t.def.validate(t.state, { type: "pass" }, "p1") !== null,
    );
    renderGame(BadamBoard, able);
    expect(playable().length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "Pass" })).toBeNull();
  });

  it("a stack beside a 7 opens into the whole suit, and closes", () => {
    const table = tableWhere((t) => stackCount(t) > 0);
    const { container } = renderGame(BadamBoard, table);
    fireEvent.click(container.querySelector("[data-stack]") as Element);
    expect(screen.getByText("The dot shows who played each card")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close ✕" }));
    expect(screen.queryByText("The dot shows who played each card")).toBeNull();
  });
});

/** Lanes with cards laid beyond the 7 (each side's cards show as a stack). */
function stackCount(t: Table): number {
  const { lanes } = t.view("p1") as { lanes: Record<string, { low: number; high: number } | null> };
  return Object.values(lanes).filter((l) => l && (l.low < 7 || l.high > 7)).length;
}
