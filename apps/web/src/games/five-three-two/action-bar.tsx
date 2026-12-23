// The one-line action bar under the felt: whose turn, what to do, and the buttons for it.

import {
  type Card,
  currentPlayer,
  type FiveAction,
  type FiveView,
  suitOf,
} from "@fg/game-five-three-two";
import type { ReactNode } from "react";
import { Button } from "../../components/ui";
import { Box, EndGame, Line, SmallButton } from "../shared/action-bar";
import { cardLabel, SUIT_GLYPH } from "../shared/cards";
import { pullsLeft, tableTrick, trumpHint } from "./logic";

/** The card picked in the hand, and whether it would be played or given back. */
export type CardPick = { kind: "play" | "give"; card: Card };

export function ActionBar({
  view,
  me,
  pick,
  myTurn,
  canAct,
  readOnly,
  quickPlay,
  nameOf,
  send,
  onCancel,
}: {
  view: FiveView;
  me: string;
  pick: CardPick | null;
  myTurn: boolean;
  canAct: boolean;
  readOnly: boolean;
  /** Quick play is on (always false when read-only), so hints say "Tap". */
  quickPlay: boolean;
  nameOf(id: string): string;
  send(a: FiveAction): void;
  onCancel(): void;
}) {
  const tap = quickPlay ? "Tap" : "Double-tap";
  const pull = view.pull;
  const maker = view.seats[(view.dealer + 1) % view.seats.length] as string;
  const yourMove =
    !readOnly &&
    (myTurn ||
      (view.phase === "trump" && maker === me) ||
      pull?.taker === me ||
      (view.phase === "roundOver" && !!view.me && !view.ready.includes(me)));
  const line = (title: ReactNode, note: ReactNode, buttons?: ReactNode) => (
    <Line lit={yourMove} badge={yourMove} title={title} note={note}>
      {buttons}
    </Line>
  );

  if (pick) {
    const to = pull ? nameOf(pull.victim) : "";
    return line(
      pick.kind === "play" ? `Play ${cardLabel(pick.card)}?` : `Give ${cardLabel(pick.card)}?`,
      pick.kind === "play"
        ? tap === "Tap"
          ? "Enter plays it"
          : "or double-tap next time"
        : `back to ${to}`,
      <>
        <SmallButton onClick={onCancel}>Change</SmallButton>
        <SmallButton
          primary
          disabled={!canAct}
          onClick={() => send({ type: pick.kind, card: pick.card })}
        >
          {pick.kind === "play" ? "✓ Play" : "🎁 Give"}
        </SmallButton>
      </>,
    );
  }

  switch (view.phase) {
    case "trump":
      return maker === me
        ? line("Choose trumps", `You need 5 tricks · ${trumpHint(view.hand)}`)
        : line(
            <>
              Dealing<span className="motion-safe:animate-pulse">…</span>
            </>,
            `You need ${view.targets[me] ?? 0} tricks this round`,
          );
    case "pull": {
      if (!pull) return null;
      const extra = pullsLeft(view, pull.taker);
      if (pull.taker === me) {
        return pull.stage === "take"
          ? line(
              `Take a card from ${nameOf(pull.victim)}`,
              `You won extra tricks · ${extra} card${extra > 1 ? "s" : ""} to take`,
            )
          : line(`Give ${nameOf(pull.victim)} a card back`, `${tap} a glowing card`);
      }
      if (pull.victim === me) {
        return line(`${nameOf(pull.taker)} is taking a card`, "You were short last round");
      }
      return line(`${nameOf(pull.taker)} takes from ${nameOf(pull.victim)}`, "Settling last round");
    }
    case "play": {
      const { winner } = tableTrick(view);
      const done = winner ? `${nameOf(winner)} won the last trick` : null;
      if (!myTurn) {
        return line(
          <>
            {nameOf(currentPlayer(view))}'s turn<span className="motion-safe:animate-pulse">…</span>
          </>,
          done ?? `You have won ${view.tricks[me] ?? 0} of ${view.targets[me] ?? 0}`,
        );
      }
      const led = view.trick[0];
      return line(
        view.trick.length === 0 ? "Your lead" : "Your turn",
        led ? `Follow ${SUIT_GLYPH[suitOf(led.card)]} if you can` : `${tap} any card to lead`,
      );
    }
    case "roundOver": {
      const end = view.me && <EndGame disabled={!canAct} onEnd={() => send({ type: "finish" })} />;
      if (view.me && !view.ready.includes(me)) {
        return (
          <Box lit={yourMove} badge={yourMove}>
            <Button className="w-full" disabled={!canAct} onClick={() => send({ type: "ready" })}>
              Deal round {view.round + 1} ▶
            </Button>
            {end}
          </Box>
        );
      }
      const notReady = view.seats.filter((p) => !view.ready.includes(p));
      return (
        <Box lit={false} badge={false}>
          <p className="text-ink/60">
            Waiting for: <strong className="text-ink">{notReady.map(nameOf).join(", ")}</strong>
          </p>
          {end}
        </Box>
      );
    }
    case "over":
      return (
        <Box lit={false} badge={false}>
          <p className="font-display text-2xl font-black">Game over</p>
        </Box>
      );
  }
}
