import { cardOf } from "../shared/cards";
import type { GameUi } from "../types";
import { FiveBoard, fiveKeys } from ".";
import { fiveRules } from "./how-to-play";

export const fiveUi: GameUi = {
  Board: FiveBoard,
  blurb: "Make your trick target",
  introKind: "cards",
  rules: fiveRules,
  shortcuts: fiveKeys,
  ownSeats: true,
  undoLabel: (a) =>
    a.type === "play"
      ? `Playing ${cardOf(a)}`
      : a.type === "give"
        ? `Giving back ${cardOf(a)}`
        : null,
};
