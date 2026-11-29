import type { PublicPlayer } from "@fg/protocol";
import type { ComponentType } from "react";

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
  sendAction(action: Action): void;
}

// biome-ignore lint/suspicious/noExplicitAny: heterogeneous map of game components.
export type AnyGameComponent = ComponentType<GameProps<any, any>>;
