import {
  type Card,
  currentPlayer,
  type FiveAction,
  type FiveView,
  givable,
  playableCards,
  suitOf,
} from "@fg/game-five-three-two";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Confetti } from "../../components/confetti";
import { Button } from "../../components/ui";
import { useAutoAction } from "../../hooks/use-auto-action";
import { useDoubleTap } from "../../hooks/use-double-tap";
import { type GameKeys, moveCursor, useGameKeys } from "../../hooks/use-game-keys";
import { useQuickPlay } from "../../hooks/use-quick-play";
import { showScale } from "../../storage";
import { useRoom } from "../../store/room";
import { Box, EndGame, Line, SmallButton } from "../shared/action-bar";
import { cardLabel, SUIT_GLYPH, SUITS, type Suit, seatColor } from "../shared/cards";
import { Hand } from "../shared/hand";
import type { GameProps } from "../types";
import { type FiveEvent, fiveEvents, pullsLeft, tableTrick } from "./logic";
import { RoundStrip, RoundSummary, ScoreCard } from "./summary";
import { Table } from "./table";

type Pick = { kind: "play" | "give"; card: Card };

/** This board's keyboard shortcuts (also listed in the shortcuts dialog, H). */
export const fiveKeys = {
  pick: { keys: ["←", "→"], does: "Pick trumps, a card to take, or a card to play" },
  choose: { keys: ["Enter"], does: "Choose it, or deal the next round" },
} satisfies GameKeys;

/**
 * 5-3-2 for a phone: the felt with the trick and the trump badge, a one-line action bar,
 * your hand as a fan, and a dock with everyone's "tricks won / target" along the bottom.
 */
export function FiveBoard({
  view,
  me,
  players,
  canAct,
  readOnly,
  sendAction,
  quickPlay,
}: GameProps<FiveView, FiveAction>) {
  const realName = (id: string) => players.find((p) => p.id === id)?.name ?? "?";
  const nameOf = (id: string) => (id === me && !readOnly ? "You" : realName(id));
  const showToast = useRoom((s) => s.showToast);
  const celebration = useFiveEvents(view);

  const seated = view.me !== null;
  const myTurn = seated && view.phase === "play" && currentPlayer(view) === view.me;
  const pull = view.pull;
  const iGive = seated && pull?.taker === me && pull.stage === "give";
  const playable = myTurn ? playableCards(view, me, view.hand) : [];
  const giveable = iGive && pull?.taken ? givable(view.hand) : [];
  const lit = iGive ? giveable : playable;

  // Tap-then-confirm, as in Badam Saat: a tap selects and the action bar sends it; a double
  // tap sends at once. A selection that stops being valid is simply ignored.
  const [rawPick, setPick] = useState<Pick | null>(null);
  const pick =
    rawPick &&
    ((rawPick.kind === "play" && playable.includes(rawPick.card)) ||
      (rawPick.kind === "give" && giveable.includes(rawPick.card)))
      ? rawPick
      : null;
  const send = (action: FiveAction) => {
    setPick(null);
    // Only one card you could play (or give back)? Then there's nothing to undo.
    sendAction(action, {
      forced: (action.type === "play" || action.type === "give") && lit.length === 1,
    });
  };
  const doubleTap = useDoubleTap();
  const tapOwn = (card: Card) => {
    if (!canAct) return;
    if (view.phase === "trump") {
      showToast("Choose trumps on the table", "hint");
      return;
    }
    const kind = iGive ? "give" : "play";
    // Quick play: one tap is enough.
    const first = quickPlay ? card : doubleTap(card);
    if (first !== null && lit.includes(first)) {
      send({ type: kind, card: first });
      return;
    }
    if (!lit.includes(card)) {
      showToast(
        iGive
          ? "Keep at least 1 of that suit — give a glowing card"
          : view.trick.length === 0
            ? "Trumps can't be led yet — play a glowing card"
            : `Follow ${SUIT_GLYPH[suitOf(view.trick[0]?.card ?? card)]} — play a glowing card`,
        "hint",
      );
      return;
    }
    setPick(pick?.card === card ? null : { kind, card });
  };

  const [holding, releaseHold] = useLastTrickHold(view);
  const showSummary = !holding && (view.phase === "roundOver" || view.phase === "over");
  const [scoresOpen, setScoresOpen] = useScoreCard(view, holding);
  const choosing = view.phase === "trump" && view.seats[(view.dealer + 1) % 3] === me;
  // Trumps are asked twice: a tap picks a suit, "Yes" confirms (cleared outside the choice).
  const [rawTrumpPick, setTrumpPick] = useState<Suit | null>(null);
  const trumpPick = choosing && canAct ? rawTrumpPick : null;
  const handMode = !canAct ? "idle" : myTurn || iGive ? "play" : choosing ? "give" : "idle";

  // Quick play: when there's only one card you could play (or give back), it goes.
  const [onlyCard] = lit;
  const auto =
    quickPlay && canAct && lit.length === 1 && onlyCard
      ? ({ type: iGive ? "give" : "play", card: onlyCard } as const)
      : null;
  useAutoAction(JSON.stringify(view), auto, (a) => sendAction(a, { forced: true }));

  // Keyboard: ← → go through the suits (choosing trumps), the face-down cards (taking one)
  // or the cards you could play or give; Enter does it, or deals the next round.
  const taking = seated && pull?.taker === me && pull.stage === "take" && !pull.taken;
  const onTable = (choosing || taking) && canAct;
  const options: string[] = !canAct
    ? []
    : choosing
      ? [...SUITS]
      : taking
        ? Array.from({ length: pull?.cardsDown ?? 0 }, (_, i) => `take:${i}`)
        : lit;
  const [rawCursor, setCursor] = useState<string | null>(null);
  const cursor = onTable && rawCursor && options.includes(rawCursor) ? rawCursor : null;
  useGameKeys(
    fiveKeys,
    {
      pick: moveCursor(options, onTable ? cursor : (pick?.card ?? null), (x) => {
        if (onTable) {
          setCursor(x);
          setTrumpPick(null);
        } else setPick(x ? { kind: iGive ? "give" : "play", card: x } : null);
      }),
      choose: () => {
        if (choosing && trumpPick) send({ type: "trump", suit: trumpPick });
        else if (choosing && cursor) setTrumpPick(cursor as Suit);
        else if (taking && cursor) send({ type: "take", index: Number(cursor.slice(5)) });
        else if (pick) send({ type: pick.kind, card: pick.card });
        else if (view.phase === "roundOver" && seated && !view.ready.includes(me)) {
          send({ type: "ready" });
        }
      },
    },
    canAct && !readOnly,
  );

  return (
    <div className="-mt-3 flex flex-col gap-2.5">
      {celebration && (
        <Banners key={celebration.id} events={celebration.events} me={me} nameOf={nameOf} />
      )}
      {scoresOpen && <ScoreCard view={view} nameOf={nameOf} onClose={() => setScoresOpen(false)} />}
      {showSummary ? (
        <RoundSummary view={view} nameOf={nameOf} />
      ) : holding ? (
        // The round's last trick stays on the felt for a few seconds (or until tapped), with
        // the round's results laid over its bottom edge; the Deal button is already in the bar.
        <button
          type="button"
          onClick={releaseHold}
          aria-label="Last trick — tap to see the scores"
          className="relative block w-full touch-manipulation text-left"
          data-last-trick=""
        >
          <Table
            view={view}
            me={me}
            nameOf={nameOf}
            canAct={false}
            onTrump={() => {}}
            onTake={() => {}}
          />
          <RoundStrip view={view} me={me} nameOf={nameOf} />
        </button>
      ) : (
        <Table
          view={view}
          me={me}
          nameOf={nameOf}
          canAct={canAct}
          onTrump={(suit) => send({ type: "trump", suit })}
          onTake={(index) => send({ type: "take", index })}
          cursor={cursor}
          trumpPick={trumpPick}
          onPickTrump={setTrumpPick}
        />
      )}
      <ActionBar
        view={view}
        me={me}
        pick={pick}
        myTurn={myTurn}
        canAct={canAct}
        readOnly={readOnly}
        nameOf={nameOf}
        send={send}
        onCancel={() => setPick(null)}
      />
      {!showSummary && !holding && (
        <Hand
          cards={view.hand}
          playable={lit}
          mode={handMode}
          selected={pick?.card ?? null}
          onSelect={tapOwn}
          aceHigh
          trump={view.trump ?? trumpPick}
        />
      )}
      <Dock view={view} me={me} nameOf={nameOf} onScores={() => setScoresOpen(true)} />
    </div>
  );
}

// ---------------------------------------------------------------------------

/** How long the round's last trick stays on the felt before the full summary replaces it. */
const LAST_TRICK_MS = 4500;

/**
 * When a round ends while we're watching, keep its last trick on the felt for a few
 * seconds, or until the player taps it (a reload or late join goes straight to the
 * scores). Client-only: the server is already in `roundOver`, this just delays what we draw.
 */
function useLastTrickHold(view: FiveView): [boolean, () => void] {
  const [prevPhase, setPrevPhase] = useState(view.phase);
  const [heldRound, setHeldRound] = useState<number | null>(null);
  // Adjusted during render (not in an effect) so the very render that reaches `roundOver`
  // already holds — otherwise the score card's effect would see "not holding" and open.
  if (prevPhase !== view.phase) {
    setPrevPhase(view.phase);
    if (prevPhase === "play" && view.phase === "roundOver") setHeldRound(view.round);
  }
  const holding = heldRound === view.round && view.phase === "roundOver";
  useEffect(() => {
    if (!holding) return;
    const t = setTimeout(() => setHeldRound(null), LAST_TRICK_MS * showScale());
    return () => clearTimeout(t);
  }, [holding]);
  return [holding, () => setHeldRound(null)];
}

/**
 * The score card opens by itself at the end of every round (and of the game), once the
 * round's last trick has had its moment on the felt. Not again on a reload.
 */
function useScoreCard(view: FiveView, holding: boolean): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(false);
  const seen = useRef(view.phase === "over" ? -1 : (view.lastRound?.round ?? 0));
  const ended = view.phase === "over" ? -1 : (view.lastRound?.round ?? 0);
  const phase = view.phase;
  useEffect(() => {
    if (holding) return;
    if (ended !== seen.current) {
      seen.current = ended;
      // A rematch starts with no finished round: nothing to show yet. Someone who dealt
      // the next round while the last trick was still showing has moved on already.
      if (ended !== 0 && (phase === "roundOver" || phase === "over")) setOpen(true);
    }
  }, [ended, holding, phase]);
  return [open, setOpen];
}

const SHOW_MS = 3000;

/** The events of the latest change, kept for a few seconds so banners can show. */
function useFiveEvents(view: FiveView): { id: number; events: FiveEvent[] } | null {
  const prev = useRef(view);
  const nextId = useRef(0);
  const [current, setCurrent] = useState<{ id: number; events: FiveEvent[] } | null>(null);
  useEffect(() => {
    const events = fiveEvents(prev.current, view);
    prev.current = view;
    if (events.length) setCurrent({ id: ++nextId.current, events });
  }, [view]);
  useEffect(() => {
    if (!current) return;
    const t = setTimeout(() => setCurrent(null), SHOW_MS);
    return () => clearTimeout(t);
  }, [current]);
  return current;
}

/**
 * The dock: each player's colour disc with "tricks won / target" under it, and the score
 * card button. Whoever the game is waiting on is lifted and ringed.
 */
function Dock({
  view,
  me,
  nameOf,
  onScores,
}: {
  view: FiveView;
  me: string;
  nameOf(id: string): string;
  onScores(): void;
}) {
  const waiting =
    view.phase === "play"
      ? [currentPlayer(view)]
      : view.phase === "trump"
        ? [view.seats[(view.dealer + 1) % view.seats.length] as string]
        : view.phase === "pull" && view.pull
          ? [view.pull.taker]
          : [];
  const counting = view.phase === "play" || view.phase === "roundOver" || view.phase === "over";
  return (
    <nav
      aria-label="Players"
      className="fixed inset-x-0 bottom-0 z-10 mx-auto max-w-md rounded-t-3xl bg-white/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_20px_rgb(0_0_0/0.08)] ring-1 ring-ink/10 backdrop-blur"
      data-dock=""
    >
      <ul className="flex h-[4.5rem] items-center justify-center gap-1.5 px-[4.75rem]">
        {view.seats.map((id) => {
          const target = view.targets[id] ?? 0;
          const won = view.tricks[id] ?? 0;
          const active = waiting.includes(id);
          const ready = view.phase === "roundOver" && view.ready.includes(id);
          const mine = id === me;
          const made = counting && won >= target;
          return (
            <li
              key={id}
              className={`flex w-14 flex-col items-center gap-0.5 rounded-xl py-1 transition ${
                active ? "-translate-y-1 bg-sun/35" : ""
              }`}
              data-seat={id}
              data-active={active || undefined}
              title={nameOf(id)}
              aria-label={`${nameOf(id)}: won ${won} of ${target}${active ? ", their turn" : ""}`}
            >
              <span
                className={`flex size-8 items-center justify-center rounded-full font-display font-black text-white ${
                  mine ? "text-[11px]" : "text-sm"
                } ${seatColor(view.seats, id)} ${active ? "ring-3 ring-sun motion-safe:animate-pulse" : ""}`}
              >
                {ready ? "✓" : mine ? "You" : nameOf(id).slice(0, 1).toUpperCase()}
              </span>
              <span
                className={`font-display text-base leading-none font-black tabular-nums ${
                  made ? "text-leaf" : "text-ink/75"
                }`}
              >
                {counting ? won : "–"}
                <span className="text-sm text-ink/45">/{target}</span>
              </span>
            </li>
          );
        })}
        <li className="flex w-12 flex-col items-center">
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

function ActionBar({
  view,
  me,
  pick,
  myTurn,
  canAct,
  readOnly,
  nameOf,
  send,
  onCancel,
}: {
  view: FiveView;
  me: string;
  pick: Pick | null;
  myTurn: boolean;
  canAct: boolean;
  readOnly: boolean;
  nameOf(id: string): string;
  send(a: FiveAction): void;
  onCancel(): void;
}) {
  // Quick play plays on one tap, so the hints say "Tap".
  const tap = useQuickPlay() ? "Tap" : "Double-tap";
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
        ? line("Choose trumps", "You need 5 tricks — pick your strongest suit")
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

const CONFETTI = ["bg-q-red", "bg-sun", "bg-leaf", "bg-lake", "bg-paper"];

/** Big moments only: a card taken from you, and the winner. (The score card shows each round.) */
function Banners({
  events,
  me,
  nameOf,
}: {
  events: FiveEvent[];
  me: string;
  nameOf(id: string): string;
}) {
  const lines = events.flatMap((e): { key: string; text: string; tone: string }[] => {
    switch (e.type) {
      case "take":
        return e.victim === me && e.card
          ? [
              {
                key: "take",
                text: `${nameOf(e.taker)} took your ${cardLabel(e.card)}`,
                tone: "bg-berry",
              },
            ]
          : [];
      case "win":
        return [
          {
            key: "win",
            text: `🏆 ${e.winners.map(nameOf).join(" & ")} ${
              e.winners.length > 1 || e.winners[0] === me ? "win" : "wins"
            }!`,
            tone: "bg-ink text-2xl",
          },
        ];
      default:
        return [];
    }
  });
  if (lines.length === 0) return null;
  const party = events.some((e) => e.type === "win");
  return (
    <>
      {party && <Confetti colors={CONFETTI} />}
      <div
        role="status"
        className="pointer-events-none fixed inset-x-0 top-1/3 z-30 flex flex-col items-center gap-2 px-4"
      >
        {lines.map((l) => (
          <p
            key={l.key}
            className={`rounded-2xl px-5 py-3 text-center font-display font-black text-white shadow-xl motion-safe:animate-banner-pop ${l.tone}`}
          >
            {l.text}
          </p>
        ))}
      </div>
    </>
  );
}
