import { cardOf } from "../shared/cards";
import type { GameUi } from "../types";
import { BadamBoard, badamKeys } from ".";
import { badamRules } from "./how-to-play";

export const badamUi: GameUi = {
  Board: BadamBoard,
  blurb: "Build out from the 7s",
  introKind: "cards",
  rules: badamRules,
  shortcuts: badamKeys,
  ownSeats: true,
  undoLabel: (a) =>
    a.type === "play"
      ? `Playing ${cardOf(a)}`
      : a.type === "give"
        ? `Giving ${cardOf(a)}`
        : a.type === "pass"
          ? "Passing"
          : null,
};
