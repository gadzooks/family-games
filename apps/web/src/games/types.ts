import type { PublicPlayer } from "@fg/protocol";
import type { ComponentType, ReactNode } from "react";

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
