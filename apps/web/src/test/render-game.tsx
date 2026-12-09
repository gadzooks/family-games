// Helpers for component tests of game screens: build a real game state with the rules
// package (seeded, so it's the same every run), render the screen in happy-dom from that
// player's view, and catch what it sends. No server, no browser. See docs/TESTING.md.
import { type AnyGameDefinition, createTestCtx, type GameCtx } from "@fg/engine";
import type { PublicPlayer } from "@fg/protocol";
import { cleanup, render } from "@testing-library/react";
import { afterEach, vi } from "vitest";
import type { AnyGameComponent } from "../games/types";

afterEach(cleanup);

export const NAMES = ["Asha", "Ravi", "Kiran", "Dev", "Esha", "Farah"];
/** Seat ids p1, p2, … (Asha is p1). */
export const seats = (n: number) => Array.from({ length: n }, (_, i) => `p${i + 1}`);

/** A game being played in memory: real rules, seeded randomness. */
export class Table<State = unknown> {
  readonly ctx: GameCtx;
  state: State;
  constructor(
    readonly def: AnyGameDefinition,
    readonly players: string[],
    seed = 1,
    options?: unknown,
  ) {
    this.ctx = createTestCtx(seed);
    this.state = def.setup(players, this.ctx, options) as State;
  }

  view(me: string) {
    return this.def.viewFor(this.state, me);
  }
  active(): string[] {
    return this.def.activePlayers(this.state);
  }

  /** Apply a move, failing loudly if the rules refuse it. */
  act(by: string, action: unknown): this {
    const reason = this.def.validate(this.state, action, by);
    if (reason) throw new Error(`${by} can't ${JSON.stringify(action)}: ${reason}`);
    this.state = this.def.apply(this.state, action, by, this.ctx) as State;
    return this;
  }

  /** Let every player move like an easy computer until `done` (or fail after `max` moves). */
  playUntil(done: (t: this) => boolean, max = 2000): this {
    for (let i = 0; !done(this); i++) {
      if (i >= max) throw new Error("playUntil: never got there");
      const [by] = this.active();
      if (!by) throw new Error("playUntil: nobody to move");
      const action = this.def.bot?.(this.state, by, "easy", this.ctx);
      if (!action) throw new Error(`playUntil: no move for ${by}`);
      this.act(by, action);
    }
    return this;
  }
}

export interface ScreenOptions {
  me?: string;
  quickPlay?: boolean;
  readOnly?: boolean;
  canAct?: boolean;
}

/**
 * Render `Board` as `me` (default p1) sees `table` now. Returns the render result, the
 * `sendAction` spy, `actions()` (the moves it was given), and `update()` to re-render
 * after the table moved on (as a new state from the server would).
 */
export function renderGame(Board: AnyGameComponent, table: Table, opts: ScreenOptions = {}) {
  const me = opts.me ?? "p1";
  const sendAction = vi.fn();
  const players: PublicPlayer[] = table.players.map((id, i) => ({
    id,
    name: NAMES[i] ?? id,
    connected: true,
  }));
  const props = () => ({
    view: table.view(me),
    me,
    readOnly: opts.readOnly ?? false,
    activePlayers: table.active(),
    gamePlayers: table.players,
    players,
    canAct: opts.canAct ?? !opts.readOnly,
    sendAction,
    quickPlay: opts.quickPlay ?? false,
  });
  const result = render(<Board {...props()} />);
  return {
    ...result,
    sendAction,
    /** The moves sent so far (without the Undo-bar options). */
    actions: () => sendAction.mock.calls.map((call) => call[0]),
    update: () => result.rerender(<Board {...props()} />),
  };
}
