import { games } from "@fg/games";
import type { IntroKind } from "../components/intros/pick";
import type { Shortcut } from "../components/shortcuts-dialog";
import { savedOptions } from "../storage";
import { BadamBoard } from "./badam-saat";
import { badamRules } from "./badam-saat/how-to-play";
import { ConnectFiveBoard } from "./connect-five";
import { connectFiveRules } from "./connect-five/how-to-play";
import { FiveBoard } from "./five-three-two";
import { fiveRules } from "./five-three-two/how-to-play";
import { MendiBoard } from "./mendicot";
import { mendiRules } from "./mendicot/how-to-play";
import { QwixxBoard } from "./qwixx";
import { qwixxRules } from "./qwixx/how-to-play";
import { SariBoard } from "./saripat";
import { sariRules } from "./saripat/how-to-play";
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
  saripat: SariBoard,
  connectfive: ConnectFiveBoard,
};

/**
 * The games this app can show, in registry order: those with a UI component. A game's
 * rules can land (and be tested on the server) before its screen exists.
 */
export const shownGames = Object.values(games).filter((g) => g.id in gameComponents);

/** A house rule the host can switch on or off in the lobby (see GameDefinition.optionsSchema). */
export interface GameOption {
  key: string;
  label: string;
  note: string;
  /** Shown only when the table has exactly this many players. */
  players?: number;
}

/** House rules per game, and the app's starting choice for each. */
export const gameOptions: Partial<
  Record<string, { options: GameOption[]; defaults: Record<string, boolean> }>
> = {
  saripat: {
    options: [
      {
        key: "quickStart",
        label: "Quick start",
        note: "Any 6 brings a token in, not only a double six",
      },
      {
        key: "mustCapture",
        label: "Must capture",
        note: "A token goes home only after it has captured",
      },
      {
        key: "partners",
        label: "Partners",
        note: "Players opposite each other play as a team",
        players: 4,
      },
    ],
    // A double six comes up once in 36 rolls: too slow to start with on a phone.
    defaults: { quickStart: true, mustCapture: false, partners: false },
  },
};

/** The house rules to start `gameId` with: last used here, else the app's defaults. */
export function startOptions(gameId: string): Record<string, boolean> | undefined {
  const known = gameOptions[gameId];
  if (!known) return undefined;
  return { ...known.defaults, ...savedOptions(gameId) };
}

/** "How to play" walkthrough per gameId, for games that have one. */
export const gameRules: Partial<Record<string, RuleStep[]>> = {
  qwixx: qwixxRules,
  badamsaat: badamRules,
  fivethreetwo: fiveRules,
  mendicot: mendiRules,
  saripat: sariRules,
  connectfive: connectFiveRules,
};

/** Each game's own keys, shown above the common ones in the shortcuts dialog (H). */
export const gameShortcuts: Partial<Record<string, Shortcut[]>> = {
  qwixx: [
    { keys: ["R"], does: "Roll the dice" },
    { keys: ["←", "→"], does: "Pick a box you can cross off; Enter crosses it" },
    { keys: ["P"], does: "Pass" },
  ],
  badamsaat: [
    { keys: ["←", "→"], does: "Pick a card to play (or to give); Enter plays it" },
    { keys: ["P"], does: "Pass" },
  ],
  fivethreetwo: [
    { keys: ["←", "→"], does: "Pick trumps, a card to take, or a card to play" },
    { keys: ["Enter"], does: "Choose it, or deal the next round" },
  ],
  mendicot: [
    { keys: ["←", "→"], does: "Pick trumps or a card to play; Enter plays it" },
    { keys: ["Enter"], does: "Deal the next hand" },
  ],
  connectfive: [
    { keys: ["←", "→"], does: "Pick a card and a space; Enter plays it" },
    { keys: ["S"], does: "Swap a dead card" },
    { keys: ["P"], does: "Pass (only when nothing fits)" },
  ],
  saripat: [
    { keys: ["R"], does: "Roll the dice" },
    { keys: ["←", "→"], does: "Pick a token to move; Enter moves it" },
    { keys: ["1", "2"], does: "Use the first or second die" },
  ],
};

/**
 * Games whose board shows the players itself, in its own quieter way: the room's row of
 * name chips is hidden while one of these is being played (it comes back between games).
 */
export const ownSeats: ReadonlySet<string> = new Set([
  "badamsaat",
  "fivethreetwo",
  "mendicot",
  "saripat",
  "connectfive",
]);

/** What each game is played with, so its start-of-game show fits (components/game-intro.tsx). */
export const introKind: Partial<Record<string, IntroKind>> = {
  badamsaat: "cards",
  fivethreetwo: "cards",
  mendicot: "cards",
  connectfive: "cards",
  qwixx: "dice",
  saripat: "dice",
  tictactoe: "board",
};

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
  saripat: (a) => (a.type === "move" ? "Moving your token" : null),
  connectfive: (a) =>
    a.type === "play"
      ? a.card === "HJ" || a.card === "SJ"
        ? "Lifting a chip"
        : `Playing ${card(a)}`
      : null,
};
