import {
  type BadamAction,
  type BadamView,
  type Card,
  currentPlayer,
  type LogEvent,
  legalCards,
} from "@fg/game-badam-saat";
import { type ReactNode, useState } from "react";
import { Confetti } from "../../components/confetti";
import { Button } from "../../components/ui";
import { useAutoAction } from "../../hooks/use-auto-action";
import { useTapToPlay } from "../../hooks/use-double-tap";
import { type GameKeys, moveCursor, useGameKeys } from "../../hooks/use-game-keys";
import { useRoom } from "../../store/room";
import { Box, EndGame, Line, SmallButton } from "../shared/action-bar";
import { CardBack, cardLabel, seatColor } from "../shared/cards";
import { Hand } from "../shared/hand";
import { namesFor } from "../shared/names";
import { useScoreCard } from "../shared/use-score-card";
import { useTransient } from "../shared/use-transient";
import type { GameProps } from "../types";
import { type BadamEvent, badamEvents } from "./events";
import { RoundSummary, ScoreCard } from "./summary";
import { Table } from "./table";

type Pick = { kind: "play"; card: Card };

/** This board's keyboard shortcuts (also listed in the shortcuts dialog, H). */
export const badamKeys = {
  pick: { keys: ["←", "→"], does: "Pick a card to play (or to give)" },
  play: { keys: ["Enter"], does: "Play it, or deal the next round" },
  pass: { keys: ["P"], does: "Pass" },
} satisfies GameKeys;

export function BadamBoard({
  view,
  me,
  players,
  canAct,
  readOnly,
  sendAction,
  quickPlay,
}: GameProps<BadamView, BadamAction>) {
  const { nameOf } = namesFor(players, me, readOnly);
  const showToast = useRoom((s) => s.showToast);
  const celebration = useTransient(view, badamEvents, SHOW_MS);
  const events = celebration?.events ?? [];

  const seated = view.me !== null;
  const myTurn = seated && view.phase === "play" && currentPlayer(view) === view.me;
  const playable = myTurn ? legalCards(view.lanes, view.hand) : [];

  // Tap-then-confirm, as in Qwixx: a tap only selects; the action bar sends it. A selection
  // that stops being valid (someone else moved) is simply ignored.
  const [rawPick, setPick] = useState<Pick | null>(null);
  const pick = rawPick && playable.includes(rawPick.card) ? rawPick : null;
  const toggle = (next: Pick) => setPick(pick?.card === next.card ? null : next);
  const send = (action: BadamAction) => {
    setPick(null);
    // Only one card you could play? Then skip the Undo bar.
    sendAction(action, { forced: action.type === "play" && playable.length === 1 });
  };

  // A double tap on a card you could play sends it straight away; a single tap selects it
  // and the action bar asks to confirm.
  const tapToPlay = useTapToPlay(quickPlay);
  const tapOwn = (card: Card) => {
    if (!canAct) return;
    const first = tapToPlay(card, playable);
    if (first) {
      send({ type: "play", card: first });
      return;
    }
    if (!playable.includes(card)) {
      showToast(`${cardLabel(card)} can't go down yet`, "hint");
      return;
    }
    toggle({ kind: "play", card });
  };

  // Quick play passes for you when nothing fits.
  const auto =
    quickPlay && canAct && myTurn && playable.length === 0 ? ({ type: "pass" } as const) : null;
  useAutoAction(JSON.stringify(view), auto, (a) => sendAction(a, { forced: true }));

  // Keyboard: ← → go through the cards you could play, Enter plays the picked one,
  // P passes (only when nothing fits).
  useGameKeys(
    badamKeys,
    {
      pick: moveCursor(playable, pick?.card ?? null, (card) =>
        setPick(card ? { kind: "play", card } : null),
      ),
      play: () => {
        if (pick) send({ type: "play", card: pick.card });
        else if (view.phase === "roundOver" && seated && !view.ready.includes(me)) {
          send({ type: "ready" });
        }
      },
      pass: () => myTurn && playable.length === 0 && !!view.lanes.H && send({ type: "pass" }),
    },
    canAct && !readOnly,
  );

  const showSummary = view.phase === "roundOver" || view.phase === "over";
  const [scoresOpen, setScoresOpen] = useScoreCard(
    view.phase === "over" ? -1 : (view.lastRound?.round ?? 0),
  );

  // During play everything has to fit on one phone screen: table, one-line action bar and
  // hand, with the players and scores in a dock along the bottom.
  return (
    <div className="-mt-3 flex flex-col gap-2.5">
      {celebration && <Banners key={celebration.id} events={events} nameOf={nameOf} />}
      {scoresOpen && <ScoreCard view={view} nameOf={nameOf} onClose={() => setScoresOpen(false)} />}
      <Table
        view={view}
        events={events}
        nameOf={nameOf}
        mine={canAct ? playable : []}
        onSlot={tapOwn}
      />
      <ActionBar
        view={view}
        me={me}
        pick={pick}
        myTurn={myTurn}
        playable={playable}
        canAct={canAct}
        readOnly={readOnly}
        quickPlay={quickPlay}
        nameOf={nameOf}
        send={send}
        onCancel={() => setPick(null)}
      />
      {showSummary ? (
        <RoundSummary view={view} nameOf={nameOf} />
      ) : (
        <Hand
          cards={view.hand}
          playable={playable}
          mode={canAct && myTurn ? "play" : "idle"}
          selected={pick?.card ?? null}
          onSelect={tapOwn}
        />
      )}
      <Dock view={view} nameOf={nameOf} onScores={() => setScoresOpen(true)} />
    </div>
  );
}

// ---------------------------------------------------------------------------

const SHOW_MS = 3500;

/**
 * The dock along the bottom of the screen: everyone's colour disc (the same colour as the
 * dots on the cards they played) with how many cards they hold, and the score card button.
 * Whoever the game is waiting on is lifted and ringed. It sits between the reactions and
 * chat buttons, which float over its corners.
 */
function Dock({
  view,
  nameOf,
  onScores,
}: {
  view: BadamView;
  nameOf(id: string): string;
  onScores(): void;
}) {
  const turn = view.phase === "play" ? currentPlayer(view) : null;
  return (
    <nav
      aria-label="Players"
      className="fixed inset-x-0 bottom-0 z-10 mx-auto max-w-md rounded-t-3xl bg-white/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_20px_rgb(0_0_0/0.08)] ring-1 ring-ink/10 backdrop-blur"
      data-dock=""
    >
      <ul className="flex h-[4.25rem] items-center justify-center gap-1 px-[4.75rem]">
        {view.seats.map((id) => {
          const count = view.handCounts[id] ?? 0;
          const active = turn === id;
          const ready = view.phase === "roundOver" && view.ready.includes(id);
          const mine = id === view.me;
          return (
            <li
              key={id}
              className={`flex w-11 flex-col items-center gap-0.5 rounded-xl py-1 transition ${
                active ? "-translate-y-1 bg-sun/35" : ""
              }`}
              data-seat={id}
              data-active={active || undefined}
              title={nameOf(id)}
              aria-label={`${nameOf(id)}: ${count} cards${active ? ", their turn" : ""}`}
            >
              <span
                className={`flex size-8 items-center justify-center rounded-full font-display font-black text-white ${
                  mine ? "text-[11px]" : "text-sm"
                } ${seatColor(view.seats, id)} ${active ? "ring-3 ring-sun motion-safe:animate-pulse" : ""}`}
              >
                {ready ? "✓" : mine ? "You" : nameOf(id).slice(0, 1).toUpperCase()}
              </span>
              <span className="flex items-center gap-0.5 text-sm font-bold text-ink/70 tabular-nums">
                <CardBack className="h-3.5 w-2.5" />
                {count}
              </span>
            </li>
          );
        })}
        <li className="flex w-11 flex-col items-center">
          <button
            type="button"
            onClick={onScores}
            className="flex flex-col items-center gap-0.5 py-1"
            aria-label="Scores"
          >
            <span className="flex size-8 items-center justify-center rounded-full bg-paper text-lg ring-2 ring-ink/10">
              📋
            </span>
            <span className="text-[11px] font-bold text-ink/70">Scores</span>
          </button>
        </li>
      </ul>
    </nav>
  );
}

/** What a log entry says, in a few words. */
function moveText(e: LogEvent, nameOf: (id: string) => string): string {
  return e.t === "play" ? `${nameOf(e.by)} played ${cardLabel(e.card)}` : `${nameOf(e.by)} passed`;
}

function ActionBar({
  view,
  me,
  pick,
  myTurn,
  playable,
  canAct,
  readOnly,
  quickPlay,
  nameOf,
  send,
  onCancel,
}: {
  view: BadamView;
  me: string;
  pick: Pick | null;
  myTurn: boolean;
  playable: Card[];
  canAct: boolean;
  readOnly: boolean;
  /** Quick play is on (always false when read-only), so hints say "Tap". */
  quickPlay: boolean;
  nameOf(id: string): string;
  send(a: BadamAction): void;
  onCancel(): void;
}) {
  const tap = quickPlay ? "Tap" : "Double-tap";
  const yourMove =
    !readOnly && (myTurn || (view.phase === "roundOver" && !!view.me && !view.ready.includes(me)));
  const lit = yourMove;
  const latest = view.log.at(-1);
  const lastMove = latest ? moveText(latest, nameOf) : null;
  const line = (title: ReactNode, note: ReactNode, buttons?: ReactNode) => (
    <Line lit={lit} badge={yourMove} title={title} note={note}>
      {buttons}
    </Line>
  );
  const confirm = (title: ReactNode, note: ReactNode, button: string, action: BadamAction) =>
    line(
      title,
      note,
      <>
        <SmallButton onClick={onCancel}>Change</SmallButton>
        <SmallButton primary disabled={!canAct} onClick={() => send(action)}>
          {button}
        </SmallButton>
      </>,
    );

  if (pick) {
    return confirm(
      `Play ${cardLabel(pick.card)}?`,
      tap === "Tap" ? "Enter plays it" : "or double-tap next time",
      "✓ Play",
      {
        type: "play",
        card: pick.card,
      },
    );
  }

  switch (view.phase) {
    case "play": {
      if (!myTurn) {
        const turn = currentPlayer(view);
        return line(
          <>
            {nameOf(turn)}'s turn<span className="motion-safe:animate-pulse">…</span>
          </>,
          lastMove ?? "Waiting for 7♥",
        );
      }
      if (!view.lanes.H) return line("You start with 7♥!", `${tap} it to open the round`);
      // You must play if you can, so Pass only shows when nothing fits.
      if (playable.length > 0) return line("Your turn", `${tap} a glowing card`);
      return line(
        "Your turn",
        "Nothing fits — pass",
        <SmallButton primary disabled={!canAct} onClick={() => send({ type: "pass" })}>
          Pass
        </SmallButton>,
      );
    }
    case "roundOver": {
      const end = view.me && <EndGame disabled={!canAct} onEnd={() => send({ type: "finish" })} />;
      if (view.me && !view.ready.includes(me)) {
        return (
          <Box lit={lit} badge={yourMove}>
            <Button className="w-full" disabled={!canAct} onClick={() => send({ type: "ready" })}>
              Deal round {view.round + 1} ▶
            </Button>
            {end}
          </Box>
        );
      }
      const notReady = view.seats.filter((p) => !view.ready.includes(p));
      return (
        <Box lit={lit} badge={yourMove}>
          <p className="text-ink/60">
            Waiting for: <strong className="text-ink">{notReady.map(nameOf).join(", ")}</strong>
          </p>
          {end}
        </Box>
      );
    }
    case "over":
      return (
        <Box lit={lit} badge={yourMove}>
          <p className="font-display text-2xl font-black">Game over</p>
        </Box>
      );
  }
}

const CONFETTI = ["bg-q-red", "bg-sun", "bg-leaf", "bg-lake", "bg-paper"];

/** Big moments: someone going out, and the winner. */
function Banners({ events, nameOf }: { events: BadamEvent[]; nameOf(id: string): string }) {
  const lines = events.flatMap((e): { key: string; text: string; tone: string }[] => {
    switch (e.type) {
      case "out":
        return [{ key: "out", text: `🎉 ${nameOf(e.winner)} went out!`, tone: "bg-lake" }];
      case "win":
        return [
          {
            key: "win",
            text: `🏆 ${e.winners.map(nameOf).join(" & ")} ${
              e.winners.length > 1 || nameOf(e.winners[0] ?? "") === "You" ? "win" : "wins"
            }!`,
            tone: "bg-ink text-2xl",
          },
        ];
      default:
        return [];
    }
  });
  const won = events.some((e) => e.type === "win" || e.type === "out");
  if (lines.length === 0) return null;
  return (
    <>
      {won && <Confetti colors={CONFETTI} />}
      <div
        role="status"
        className="pointer-events-none fixed inset-x-0 top-1/3 z-30 flex flex-col items-center gap-2 px-4"
      >
        {lines.map((l) => (
          <p
            key={l.key}
            className={`relative rounded-2xl px-5 py-3 text-center font-display font-black text-white shadow-xl motion-safe:animate-banner-pop ${l.tone}`}
          >
            {l.text}
          </p>
        ))}
      </div>
    </>
  );
}
