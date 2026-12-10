import { cardOf } from "../shared/cards";
import type { GameUi } from "../types";
import { MendiBoard, mendiKeys } from ".";
import { mendiRules } from "./how-to-play";

export const mendiUi: GameUi = {
  Board: MendiBoard,
  blurb: "Team up, capture the 10s",
  introKind: "cards",
  rules: mendiRules,
  shortcuts: mendiKeys,
  ownSeats: true,
  undoLabel: (a) => (a.type === "play" ? `Playing ${cardOf(a)}` : null),
};
