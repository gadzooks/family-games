import type { PublicPlayer } from "@fg/protocol";
import type { ComponentType, ReactNode } from "react";
import type { IntroKind } from "../components/intros/pick";
import type { GameKeys } from "../hooks/use-game-keys";

/** Props every game UI receives. Game components never touch the socket directly. */
export interface GameProps<View = unknown, Action = unknown> {
  view: View;
  /**
   * Whose seat to render: our own id, or another player's while viewing as them.
   * (A spectator who hasn't picked anyone gets their own, non-seated id.)
   */
  me: string;
  /**
   * True when spectating or viewing as another player: show what `me` would see,
   * including what they could tap, but never send actions.
   */
  readOnly: boolean;
  activePlayers: string[];
  /** Seated players in this game, in seat order. */
  gamePlayers: string[];
  /** Everyone in the room (for names and connection dots). */
  players: PublicPlayer[];
  /** False while disconnected or read-only: render controls disabled. */
  canAct: boolean;
  /**
   * Send a move. `forced`: it was the only move possible (e.g. one playable card), so
   * it goes out at once, without the Undo bar.
   */
  sendAction(action: Action, opts?: { forced?: boolean }): void;
  /**
   * Quick play is on (Settings): one tap plays with no Confirm, dice roll themselves, and
   * a move that's the only one left is made for you. Always false when read-only.
   */
  quickPlay: boolean;
}

// biome-ignore lint/suspicious/noExplicitAny: heterogeneous map of game components.
export type AnyGameComponent = ComponentType<GameProps<any, any>>;

/** One card of a game's "How to play" walkthrough (shown by components/rules-dialog.tsx). */
export interface RuleStep {
  title: string;
  body: ReactNode;
  /** A small looping animation that shows the rule in action (none for a text-only card). */
  Demo?: ComponentType;
}

/** A house rule the host can switch on or off in the lobby (see GameDefinition.optionsSchema). */
export interface GameOption {
  key: string;
  label: string;
  note: string;
  /** Shown only when the table has exactly this many players. */
  players?: number;
}

/** A move as the Undo bar sees it: just enough to describe it. */
export type UndoableMove = { type: string; card?: string; color?: string };

/**
 * Everything the app shows for one game, in one place (each game folder's `ui.ts`). Rules
 * live in @fg/games; this is only presentation. games/registry.ts collects them by id.
 */
export interface GameUi {
  Board: AnyGameComponent;
  /** One line under the game's name on its panel. */
  blurb: string;
  /** What it's played with, so the start-of-game show fits (components/game-intro.tsx). */
  introKind: IntroKind;
  /** "How to play" walkthrough. */
  rules?: RuleStep[];
  /** The board's own keys (the same list its useGameKeys call uses). */
  shortcuts?: GameKeys;
  /** House rules, and the app's starting choice for each. */
  options?: { options: GameOption[]; defaults: Record<string, boolean> };
  /**
   * The board shows the players itself, in its own quieter way: the room's row of name
   * chips is hidden while it's being played (it comes back between games).
   */
  ownSeats?: boolean;
  /**
   * Moves that wait a moment on the phone with an Undo bar before they're sent, and how
   * the bar describes them. Anything else (rolling dice, choosing trumps…) goes at once.
   */
  undoLabel?: (move: UndoableMove) => string | null;
}
