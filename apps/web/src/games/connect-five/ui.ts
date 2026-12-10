import { cardOf } from "../shared/cards";
import type { GameUi } from "../types";
import { ConnectFiveBoard, connectFiveKeys } from ".";
import { connectFiveRules } from "./how-to-play";

export const connectFiveUi: GameUi = {
  Board: ConnectFiveBoard,
  blurb: "Cards to chips, five in a row",
  introKind: "cards",
  rules: connectFiveRules,
  shortcuts: connectFiveKeys,
  ownSeats: true,
  undoLabel: (a) =>
    a.type === "play"
      ? a.card === "HJ" || a.card === "SJ"
        ? "Lifting a chip"
        : `Playing ${cardOf(a)}`
      : null,
};
