import type { GameUi } from "../types";
import { SariBoard, sariKeys } from ".";
import { sariRules } from "./how-to-play";

export const sariUi: GameUi = {
  Board: SariBoard,
  blurb: "Race round the cross",
  introKind: "dice",
  rules: sariRules,
  shortcuts: sariKeys,
  ownSeats: true,
  options: {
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
  undoLabel: (a) => (a.type === "move" ? "Moving your token" : null),
};
