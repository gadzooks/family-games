import type { PublicPlayer } from "@fg/protocol";
import type { ComponentType } from "react";

/** Props every game UI receives. Game components never touch the socket directly. */
export interface GameProps<View = unknown, Action = unknown> {
  view: View;
  /** Our player id. */
  me: string;
  activePlayers: string[];
  /** Seated players in this game, in seat order. */
  gamePlayers: string[];
  /** Everyone in the room (for names and connection dots). */
  players: PublicPlayer[];
  /** False while disconnected: render controls disabled. */
  canAct: boolean;
  sendAction(action: Action): void;
}

// biome-ignore lint/suspicious/noExplicitAny: heterogeneous map of game components.
export type AnyGameComponent = ComponentType<GameProps<any, any>>;
