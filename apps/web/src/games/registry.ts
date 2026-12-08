import { games } from "@fg/games";
import { BadamBoard } from "./badam-saat";
import { badamRules } from "./badam-saat/how-to-play";
import { FiveBoard } from "./five-three-two";
import { fiveRules } from "./five-three-two/how-to-play";
import { MendiBoard } from "./mendicot";
import { mendiRules } from "./mendicot/how-to-play";
import { QwixxBoard } from "./qwixx";
import { qwixxRules } from "./qwixx/how-to-play";
import { cardLabel } from "./shared/cards";
import { TicTacToeBoard } from "./tictactoe";
import type { AnyGameComponent, RuleStep } from "./types";

/** UI component per gameId. Rules come from @fg/games; this is only presentation. */
export const gameComponents: Record<string, AnyGameComponent> = {
  tictactoe: TicTacToeBoard,
  qwixx: QwixxBoard,
  badamsaat: BadamBoard,
  fivethreetwo: FiveBoard,
  mendicot: MendiBoard,
};

/**
 * The games this app can show, in registry order: those with a UI component. A game's
 * rules can land (and be tested on the server) before its screen exists.
 */
export const shownGames = Object.values(games).filter((g) => g.id in gameComponents);

/** "How to play" walkthrough per gameId, for games that have one. */
export const gameRules: Partial<Record<string, RuleStep[]>> = {
  qwixx: qwixxRules,
  badamsaat: badamRules,
  fivethreetwo: fiveRules,
  mendicot: mendiRules,
};

/**
 * Games whose board shows the players itself, in its own quieter way: the room's row of
 * name chips is hidden while one of these is being played (it comes back between games).
 */
export const ownSeats: ReadonlySet<string> = new Set(["badamsaat", "fivethreetwo", "mendicot"]);

type Move = { type: string; card?: string; color?: string };
const card = (a: Move) => (a.card ? cardLabel(a.card) : "");

/**
 * Moves that wait a moment on the phone with an Undo bar before they're sent, and how the
 * bar describes them. Anything else (rolling dice, choosing trumps, dealing…) goes at once.
 */
export const undoLabel: Partial<Record<string, (action: Move) => string | null>> = {
  tictactoe: (a) => (a.type === "place" ? "Placing your mark" : null),
  qwixx: (a) =>
    a.type === "markWhite" || a.type === "markColor"
      ? `Crossing off on ${a.color}`
      : a.type === "passWhite" || a.type === "passColor"
        ? "Passing"
        : null,
  badamsaat: (a) =>
    a.type === "play"
      ? `Playing ${card(a)}`
      : a.type === "give"
        ? `Giving ${card(a)}`
        : a.type === "pass"
          ? "Passing"
          : null,
  fivethreetwo: (a) =>
    a.type === "play" ? `Playing ${card(a)}` : a.type === "give" ? `Giving back ${card(a)}` : null,
  mendicot: (a) => (a.type === "play" ? `Playing ${card(a)}` : null),
};
