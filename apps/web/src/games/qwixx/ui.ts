import type { GameUi } from "../types";
import { QwixxBoard, qwixxKeys } from ".";
import { qwixxRules } from "./how-to-play";

export const qwixxUi: GameUi = {
  Board: QwixxBoard,
  blurb: "Roll, cross off, race",
  introKind: "dice",
  rules: qwixxRules,
  shortcuts: qwixxKeys,
  undoLabel: (a) =>
    a.type === "markWhite" || a.type === "markColor"
      ? `Crossing off on ${a.color}`
      : a.type === "passWhite" || a.type === "passColor"
        ? "Passing"
        : null,
};
