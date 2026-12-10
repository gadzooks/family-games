import {
  BOARD,
  type C5Action,
  type C5View,
  type Card,
  CELLS,
  isCorner,
  isJack,
  isOneEyed,
  isTwoEyed,
  lockedCells,
  SIZE,
  type Team,
  teamMembers,
} from "@fg/game-connect-five";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Confetti } from "../../components/confetti";
import { useAutoAction } from "../../hooks/use-auto-action";
import { useDoubleTap } from "../../hooks/use-double-tap";
import { type GameKeys, moveCursor, useGameKeys } from "../../hooks/use-game-keys";
import { useQuickPlay } from "../../hooks/use-quick-play";
import { useRoom } from "../../store/room";
import { Box, Line, SmallButton } from "../shared/action-bar";
import { cardLabel, isRed, rankLabel, SUIT_GLYPH, suitOf } from "../shared/cards";
import { Hand } from "../shared/hand";
import type { GameProps } from "../types";
import {
  type C5Moment,
  c5Moments,
  cardMark,
  describe,
  lastSpace,
  mustPass,
  myPlays,
  playForSpace,
  quickMove,
  spaceName,
  swappable,
  TEAM_BG,
  TEAM_COLOURS,
  TEAM_HUES,
  targetsOf,
  teamName,
  winLine,
} from "./logic";
import { PokerChip } from "./poker-chip";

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
  const nameOf = (id: string) =>
    id === me && !readOnly ? "You" : (players.find((p) => p.id === id)?.name ?? "?");
  const showToast = useRoom((s) => s.showToast);
  const moment = useMoments(view);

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
  const doubleTap = useDoubleTap();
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
    const first = quickPlay ? card : doubleTap(card);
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
      {moment && <Banners key={moment.id} moments={moment.moments} view={view} nameOf={nameOf} />}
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

/**
 * The board looks like the family's printed sheet: white paper, thin black grid lines, the
 * rank at top-left and the suit at bottom-right, poker-chip rings on the free corners, and
 * the two Jack reminders printed above and below. Paper is a little taller than wide (room
 * for the reminders); its width is capped so the hand never drops off screen.
 */
const PAPER_RATIO = 100 / 109;
const BOARD_WIDTH = `min(100%, calc((100dvh - 22.5rem) * ${PAPER_RATIO}))`;

/**
 * The board: 100 printed spaces, chips on top, finished lines drawn through their chips.
 * `lit`: spaces the picked card can go (or chips it can lift); `hint`: spaces a plain card
 * in your hand fits, shown softly while nothing is picked.
 */
function Board({
  view,
  lit,
  hint,
  removing,
  onTap,
}: {
  view: C5View;
  lit: number[];
  hint: number[];
  removing: boolean;
  onTap(cell: number): void;
}) {
  const locked = lockedCells(view.lines);
  const last = lastSpace(view);
  return (
    <section
      aria-label="Board"
      className="@container relative mx-auto flex flex-col bg-white px-[2%] py-[5.5%] shadow-[0_8px_24px_-10px_rgb(0_0_0/0.45)]"
      style={{ width: BOARD_WIDTH, aspectRatio: PAPER_RATIO }}
      data-c5-board=""
    >
      <Reminder className="top-[1.2%]">One-eyed Jacks remove</Reminder>
      <div className="relative grid aspect-square w-full grid-cols-10 grid-rows-10 gap-px border border-ink bg-ink">
        {Array.from({ length: CELLS }, (_, cell) => {
          const card = BOARD[cell] ?? null;
          const chip = view.chips[cell] ?? null;
          const isLit = lit.includes(cell);
          const isHint = hint.includes(cell);
          return (
            <button
              type="button"
              // biome-ignore lint/suspicious/noArrayIndexKey: the 100 spaces never move.
              key={cell}
              onClick={() => onTap(cell)}
              aria-label={spaceLabel(view, cell, isLit, removing)}
              data-cell={cell}
              data-chip={chip ?? undefined}
              data-lit={isLit || undefined}
              className={`relative touch-manipulation bg-white leading-none transition ${
                isLit ? "z-10 ring-[0.6cqw] ring-sun ring-inset" : ""
              } ${last === cell ? "z-10 outline-[0.5cqw] outline-ink -outline-offset-[0.5cqw]" : ""}`}
            >
              {/* The glow is a tint over the white space: fading the space itself would show the black grid. */}
              {isLit && (
                <span
                  aria-hidden="true"
                  className="absolute inset-0 bg-sun/40 motion-safe:animate-pulse"
                />
              )}
              {card ? (
                <SpaceFace card={card} />
              ) : (
                <PokerChip className="absolute inset-[16%] text-ink/35" />
              )}
              {isHint && chip === null && (
                <span
                  aria-hidden="true"
                  className="absolute top-[8%] right-[8%] size-[18%] rounded-full bg-sun ring-1 ring-ink/30"
                />
              )}
              {chip !== null && (
                <span
                  aria-hidden="true"
                  className={`absolute inset-[9%] rounded-full shadow-[0_0.3cqw_0_rgb(0_0_0/0.35)] ring-1 ring-black/40 ${
                    locked.has(cell) ? "ring-[0.5cqw] ring-ink" : ""
                  } ${isLit ? "opacity-70" : ""}`}
                  style={{ background: TEAM_HUES[chip] }}
                >
                  <PokerChip className="size-full text-white/85" />
                </span>
              )}
            </button>
          );
        })}
        <Lines view={view} />
      </div>
      <Reminder className="bottom-[1.2%]">Two-eyed Jacks are wild</Reminder>
    </section>
  );
}

/** A rounded label printed on the sheet's margin, as on the paper board. */
function Reminder({ children, className }: { children: ReactNode; className: string }) {
  return (
    <p
      className={`absolute left-1/2 -translate-x-1/2 rounded-full border-[0.3cqw] border-ink px-[3cqw] py-[0.4cqw] font-sans text-[2.4cqw] font-extrabold tracking-wide whitespace-nowrap text-ink uppercase ${className}`}
    >
      {children}
    </p>
  );
}

/** A printed space: rank at top-left, suit at bottom-right, in the suit's colour. */
function SpaceFace({ card }: { card: Card }) {
  const suit = suitOf(card);
  return (
    <span
      aria-hidden="true"
      className={`absolute inset-0 font-sans ${isRed(suit) ? "text-card-red" : "text-ink"}`}
    >
      <span className="absolute top-[7%] left-[9%] text-[3.9cqw] font-medium tracking-tighter">
        {rankLabel(card)}
      </span>
      <span className="absolute right-[9%] bottom-[5%] text-[4.4cqw]">{SUIT_GLYPH[suit]}</span>
    </span>
  );
}

/** Finished lines: a stroke in the team's colour through the five spaces. */
function Lines({ view }: { view: C5View }) {
  if (view.lines.length === 0) return null;
  const at = (cell: number) => ({ x: (cell % SIZE) + 0.5, y: Math.floor(cell / SIZE) + 0.5 });
  return (
    <svg
      viewBox={`0 0 ${SIZE} ${SIZE}`}
      className="pointer-events-none absolute inset-0 z-20 size-full"
      aria-hidden="true"
    >
      {view.lines.map((l) => {
        const a = at(l.cells[0] as number);
        const b = at(l.cells[4] as number);
        return (
          <g key={l.cells.join()} strokeLinecap="round" data-line={l.team}>
            <line
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
              stroke="var(--color-ink)"
              strokeWidth={0.34}
            />
            <line
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
              stroke={TEAM_HUES[l.team]}
              strokeWidth={0.2}
            />
          </g>
        );
      })}
    </svg>
  );
}

function spaceLabel(view: C5View, cell: number, lit: boolean, removing: boolean): string {
  const chip = view.chips[cell] ?? null;
  const what = isCorner(cell) ? "Free corner" : spaceName(cell);
  const owner = chip === null ? "" : `, ${TEAM_COLOURS[chip]} chip`;
  const can = lit ? (removing ? ", can lift" : ", can play") : "";
  return `${what}${owner}${can}`;
}

// ---------------------------------------------------------------------------

function ActionBar({
  view,
  pick,
  myTurn,
  canAct,
  readOnly,
  nameOf,
  send,
  onCancel,
}: {
  view: C5View;
  pick: Card | null;
  myTurn: boolean;
  canAct: boolean;
  readOnly: boolean;
  nameOf(id: string): string;
  send(a: C5Action): void;
  onCancel(): void;
}) {
  const quick = useQuickPlay();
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
    quick ? "Tap a card, then a glowing space" : `Tap a card, then a space · ${recent}`,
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
      className="fixed inset-x-0 bottom-0 z-10 mx-auto max-w-md rounded-t-3xl bg-white/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_20px_rgb(0_0_0/0.08)] ring-1 ring-ink/10 backdrop-blur"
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

/** New lines and the win since the last snapshot, kept for a moment so banners can show. */
function useMoments(view: C5View): { id: number; moments: C5Moment[] } | null {
  const prev = useRef(view);
  const nextId = useRef(0);
  const [current, setCurrent] = useState<{ id: number; moments: C5Moment[] } | null>(null);
  useEffect(() => {
    const moments = c5Moments(prev.current, view);
    prev.current = view;
    if (moments.length) setCurrent({ id: ++nextId.current, moments });
  }, [view]);
  useEffect(() => {
    if (!current) return;
    const t = setTimeout(() => setCurrent(null), SHOW_MS);
    return () => clearTimeout(t);
  }, [current]);
  return current;
}

const CONFETTI = ["bg-lake", "bg-berry", "bg-leaf", "bg-sun", "bg-paper"];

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
              m.type === "win" ? "bg-ink" : TEAM_BG[m.team]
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
