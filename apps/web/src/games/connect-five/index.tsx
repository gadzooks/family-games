import {
  type C5Action,
  type C5View,
  type Card,
  isJack,
  isOneEyed,
  isTwoEyed,
  type Team,
  teamMembers,
} from "@fg/game-connect-five";
import { type ReactNode, useState } from "react";
import { Confetti } from "../../components/confetti";
import { useAutoAction } from "../../hooks/use-auto-action";
import { useTapToPlay } from "../../hooks/use-double-tap";
import { type GameKeys, moveCursor, useGameKeys } from "../../hooks/use-game-keys";
import { useRoom } from "../../store/room";
import { Box, Line, SmallButton } from "../shared/action-bar";
import { cardLabel } from "../shared/cards";
import { Hand } from "../shared/hand";
import { namesFor } from "../shared/names";
import { useTransient } from "../shared/use-transient";
import type { GameProps } from "../types";
import { Board } from "./board";
import {
  type C5Moment,
  c5Moments,
  cardMark,
  describe,
  mustPass,
  myPlays,
  playForSpace,
  quickMove,
  swappable,
  TEAM_BG,
  targetsOf,
  teamName,
  winLine,
} from "./logic";

/** This board's keyboard shortcuts (also listed in the shortcuts dialog, H). */
export const connectFiveKeys = {
  pick: { keys: ["←", "→"], does: "Pick a card and a space" },
  play: { keys: ["Enter"], does: "Play it" },
  swap: { keys: ["S"], does: "Swap a dead card" },
  pass: { keys: ["P"], does: "Pass (only when nothing fits)" },
} satisfies GameKeys;

/**
 * Connect 5 for a phone: the 10×10 board (as big as the screen allows), a one-line action
 * bar, your hand as a fan, and a dock with each team's lines. Tap a card and its spaces
 * glow; tap a glowing space to play it there. A space that only one of your plain cards
 * fits can be tapped straight away.
 */
export function ConnectFiveBoard({
  view,
  me,
  players,
  canAct,
  readOnly,
  sendAction,
  quickPlay,
}: GameProps<C5View, C5Action>) {
  const { nameOf } = namesFor(players, me, readOnly);
  const showToast = useRoom((s) => s.showToast);
  const moment = useTransient(view, c5Moments, SHOW_MS);

  const plays = canAct ? myPlays(view) : [];
  const myTurn = view.me !== null && view.winner === null && view.seats[view.turn] === view.me;
  const playable = [...new Set(plays.map((p) => p.card))];

  const [rawPick, setPick] = useState<Card | null>(null);
  const pick = rawPick && playable.includes(rawPick) ? rawPick : null;
  const send = (action: C5Action) => {
    setPick(null);
    // The only thing you could do? Then there's nothing to undo.
    sendAction(action, { forced: action.type !== "play" || plays.length === 1 });
  };
  const play = (card: Card, cell: number) => send({ type: "play", card, cell });

  // Cards: a tap picks (its spaces glow). A double tap, or one tap with Quick play, plays a
  // card that has only one space it could go.
  const tapToPlay = useTapToPlay(quickPlay);
  const tapCard = (card: Card) => {
    if (!canAct) return;
    if (!myTurn) {
      showToast(`It's ${nameOf(view.seats[view.turn] as string)}'s turn`, "hint");
      return;
    }
    if (!playable.includes(card)) {
      showToast(
        isJack(card) ? "No chip to lift right now" : "Both its spaces are taken: swap it",
        "hint",
      );
      return;
    }
    // (playable already holds `card`; a double tap that began on another card just selects.)
    const first = tapToPlay(card, [card]);
    const only = targetsOf(plays, card);
    if (first === card && only.length === 1) {
      play(card, only[0] as number);
      return;
    }
    setPick(pick === card ? null : card);
  };

  // Spaces: with a card picked, a glowing space plays it; otherwise the one plain card that
  // fits the space, if there is exactly one.
  const tapSpace = (cell: number) => {
    if (!canAct || !myTurn) return;
    if (pick) {
      if (targetsOf(plays, pick).includes(cell)) play(pick, cell);
      else showToast(`Tap a glowing space for ${cardLabel(pick)}`, "hint");
      return;
    }
    const fit = playForSpace(plays, cell);
    if (fit) {
      play(fit.card, fit.cell);
      return;
    }
    const chip = view.chips[cell];
    if (chip !== null && chip !== view.myTeam && plays.some((p) => isOneEyed(p.card))) {
      showToast("Pick your one-eyed Jack 👁 first", "hint");
    } else if (chip === null && plays.some((p) => isTwoEyed(p.card))) {
      showToast("Pick your wild Jack 👀 first", "hint");
    } else {
      showToast("Pick a card first", "hint");
    }
  };

  // Quick play: the only possible move (or a swap / pass when nothing fits) goes by itself.
  const auto = quickPlay && canAct ? quickMove(view) : null;
  useAutoAction(`${view.turn}:${view.log.length}:${view.swapped}`, auto, (a) =>
    sendAction(a, { forced: true }),
  );

  // Keyboard: ← → go through every play (card and space), Enter plays it, S swaps, P passes.
  const keys = plays.map((p) => `${p.card}@${p.cell}`);
  const [rawCursor, setCursor] = useState<string | null>(null);
  const cursor = rawCursor && keys.includes(rawCursor) ? rawCursor : null;
  const [cursorCard, cursorCell] = cursor ? cursor.split("@") : [null, null];
  const dead = swappable(view);
  useGameKeys(
    connectFiveKeys,
    {
      pick: moveCursor(keys, cursor, setCursor),
      play: () => cursorCard && play(cursorCard, Number(cursorCell)),
      swap: () => dead && send({ type: "swap", card: dead }),
      pass: () => mustPass(view) && send({ type: "pass" }),
    },
    canAct && !readOnly,
  );

  const lit = pick ? targetsOf(plays, pick) : cursor ? [Number(cursorCell)] : [];
  const hint = pick || cursor ? [] : plays.filter((p) => !isJack(p.card)).map((p) => p.cell);

  return (
    <div className="-mt-3 flex flex-col gap-2.5">
      {moment && <Banners key={moment.id} moments={moment.events} view={view} nameOf={nameOf} />}
      <Board
        view={view}
        lit={lit}
        hint={hint}
        removing={!!pick && isOneEyed(pick)}
        onTap={tapSpace}
      />
      <ActionBar
        view={view}
        pick={pick}
        myTurn={myTurn}
        canAct={canAct}
        readOnly={readOnly}
        quickPlay={quickPlay}
        nameOf={nameOf}
        send={send}
        onCancel={() => setPick(null)}
      />
      {view.me !== null && (
        <Hand
          cards={view.cards}
          playable={playable}
          mode={canAct && myTurn ? "play" : "idle"}
          selected={pick ?? cursorCard}
          onSelect={tapCard}
          mark={(card) => cardMark(view, card)}
        />
      )}
      <Dock view={view} me={me} nameOf={nameOf} />
    </div>
  );
}

// ---------------------------------------------------------------------------

function ActionBar({
  view,
  pick,
  myTurn,
  canAct,
  readOnly,
  quickPlay,
  nameOf,
  send,
  onCancel,
}: {
  view: C5View;
  pick: Card | null;
  myTurn: boolean;
  canAct: boolean;
  readOnly: boolean;
  /** Quick play is on (always false when read-only), so hints say "Tap". */
  quickPlay: boolean;
  nameOf(id: string): string;
  send(a: C5Action): void;
  onCancel(): void;
}) {
  const yourMove = myTurn && !readOnly;
  const line = (title: ReactNode, note: ReactNode, buttons?: ReactNode) => (
    <Line lit={yourMove} badge={yourMove} title={title} note={note}>
      {buttons}
    </Line>
  );
  const lastEvent = view.log.at(-1);
  const recent = lastEvent ? describe(lastEvent, view, nameOf) : "Five in a row makes a line";

  if (view.winner !== null) {
    const mine = view.myTeam === view.winner && !readOnly;
    const lines = view.lines.filter((l) => l.team === view.winner).length;
    return (
      <Box lit={false} badge={false}>
        <p className="font-display text-2xl font-black">
          {mine ? "🎉 " : "🏆 "}
          {winLine(view, view.winner, nameOf)}
        </p>
        <p className="text-sm text-ink/60">
          {lines} line{lines === 1 ? "" : "s"} of five
        </p>
      </Box>
    );
  }

  if (!myTurn) {
    const who = view.seats[view.turn] as string;
    const partner = view.myTeam !== null && view.turn % view.teams === view.myTeam;
    return line(
      <>
        {partner ? "Partner " : ""}
        {nameOf(who)}'s turn<span className="motion-safe:animate-pulse">…</span>
      </>,
      recent,
    );
  }

  if (pick) {
    const title = isTwoEyed(pick)
      ? "Wild Jack 👀"
      : isOneEyed(pick)
        ? "One-eyed Jack 👁"
        : `Play ${cardLabel(pick)}`;
    const note = isTwoEyed(pick)
      ? "Tap any open space"
      : isOneEyed(pick)
        ? "Tap a chip to lift it off"
        : "Tap a glowing space";
    return line(title, note, <SmallButton onClick={onCancel}>Change</SmallButton>);
  }

  const dead = swappable(view);
  if (dead) {
    return line(
      `${cardLabel(dead)} is dead`,
      "Both its spaces are taken",
      <SmallButton primary disabled={!canAct} onClick={() => send({ type: "swap", card: dead })}>
        Swap it
      </SmallButton>,
    );
  }
  if (mustPass(view)) {
    return line(
      "Nothing fits",
      "None of your cards can be played",
      <SmallButton primary disabled={!canAct} onClick={() => send({ type: "pass" })}>
        Pass
      </SmallButton>,
    );
  }
  return line(
    "Your turn",
    quickPlay ? "Tap a card, then a glowing space" : `Tap a card, then a space · ${recent}`,
  );
}

/** The dock: one panel per team, with its players (whoever is on turn ringed) and lines. */
function Dock({ view, me, nameOf }: { view: C5View; me: string; nameOf(id: string): string }) {
  const mine = view.myTeam ?? 0;
  const order = Array.from({ length: view.teams }, (_, i) => (mine + i) % view.teams);
  const onTurn = view.winner === null ? view.seats[view.turn] : null;
  return (
    <nav
      aria-label="Teams"
      className="fixed inset-x-0 bottom-0 z-10 mx-auto max-w-md rounded-t-3xl bg-card/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_20px_rgb(0_0_0/0.08)] ring-1 ring-ink/10 backdrop-blur"
      data-dock=""
    >
      <ul className="flex h-[4.5rem] items-stretch gap-1.5 px-[4.75rem] py-1.5">
        {order.map((team: Team) => {
          const lines = view.lines.filter((l) => l.team === team).length;
          return (
            <li
              key={team}
              className={`flex min-w-0 flex-1 flex-col justify-between rounded-xl px-1.5 py-1 ${
                team === view.myTeam ? "bg-lake/10 ring-1 ring-lake/30" : "bg-ink/5"
              }`}
              data-team={team}
              aria-label={`${teamName(view, team, nameOf)}: ${lines} of ${view.target} lines`}
            >
              <div className="flex items-center gap-1">
                {teamMembers(view, team).map((id) => (
                  <span
                    key={id}
                    title={nameOf(id)}
                    data-seat={id}
                    data-active={onTurn === id || undefined}
                    className={`flex size-6 shrink-0 items-center justify-center rounded-full font-display text-[10px] font-black text-white ${TEAM_BG[team]} ${
                      onTurn === id ? "ring-3 ring-sun motion-safe:animate-pulse" : ""
                    }`}
                  >
                    {id === me ? "You" : nameOf(id).slice(0, 1).toUpperCase()}
                  </span>
                ))}
              </div>
              <span
                className={`font-display text-sm leading-none font-bold whitespace-nowrap ${
                  lines >= view.target ? "text-leaf" : "text-ink/60"
                }`}
                data-lines={lines}
              >
                <strong className="text-lg">{lines}</strong>/{view.target} line
                {view.target === 1 ? "" : "s"}
              </span>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

// ---------------------------------------------------------------------------

const SHOW_MS = 2600;

const CONFETTI = ["bg-lake", "bg-berry", "bg-leaf", "bg-sun", "bg-cream"];

function Banners({
  moments,
  view,
  nameOf,
}: {
  moments: C5Moment[];
  view: C5View;
  nameOf(id: string): string;
}) {
  const win = moments.find((m) => m.type === "win");
  const shown = win ? [win] : moments.slice(0, 1);
  return (
    <>
      {win && <Confetti colors={CONFETTI} />}
      <div
        role="status"
        className="pointer-events-none fixed inset-x-0 top-1/3 z-30 flex flex-col items-center gap-2 px-4"
      >
        {shown.map((m) => (
          <div
            key={m.type}
            className={`rounded-2xl px-5 py-3 text-center font-display text-2xl font-black text-white shadow-xl motion-safe:animate-banner-pop ${
              m.type === "win" ? "bg-night" : TEAM_BG[m.team]
            }`}
          >
            {m.type === "win"
              ? `🏆 ${winLine(view, m.team, nameOf)}!`
              : `Five in a row for ${teamName(view, m.team, nameOf)}!`}
          </div>
        ))}
      </div>
    </>
  );
}
