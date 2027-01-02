import {
  type Card,
  currentPlayer,
  type FiveAction,
  type FiveView,
  givable,
  playableCards,
  suitOf,
} from "@fg/game-five-three-two";
import { useEffect, useState } from "react";
import { Confetti } from "../../components/confetti";
import { useAutoAction } from "../../hooks/use-auto-action";
import { useTapToPlay } from "../../hooks/use-double-tap";
import { type GameKeys, moveCursor, useGameKeys } from "../../hooks/use-game-keys";
import { showScale } from "../../storage";
import { useRoom } from "../../store/room";
import { cardLabel, SUIT_GLYPH, SUITS, type Suit, seatColor } from "../shared/cards";
import { Hand } from "../shared/hand";
import { namesFor } from "../shared/names";
import { useScoreCard } from "../shared/use-score-card";
import { useTransient } from "../shared/use-transient";
import type { GameProps } from "../types";
import { ActionBar, type CardPick } from "./action-bar";
import { type FiveEvent, fiveEvents } from "./logic";
import { RoundStrip, RoundSummary, ScoreCard } from "./summary";
import { Table } from "./table";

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
  const { nameOf } = namesFor(players, me, readOnly);
  const showToast = useRoom((s) => s.showToast);
  const celebration = useTransient(view, fiveEvents, SHOW_MS);

  const seated = view.me !== null;
  const myTurn = seated && view.phase === "play" && currentPlayer(view) === view.me;
  const pull = view.pull;
  const iGive = seated && pull?.taker === me && pull.stage === "give";
  const playable = myTurn ? playableCards(view, me, view.hand) : [];
  const giveable = iGive && pull?.taken ? givable(view.hand) : [];
  const lit = iGive ? giveable : playable;

  // Tap-then-confirm, as in Badam Saat: a tap selects and the action bar sends it; a double
  // tap sends at once. A selection that stops being valid is simply ignored.
  const [rawPick, setPick] = useState<CardPick | null>(null);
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
  const tapToPlay = useTapToPlay(quickPlay);
  const tapOwn = (card: Card) => {
    if (!canAct) return;
    if (view.phase === "trump") {
      showToast("Choose trumps on the table", "hint");
      return;
    }
    const kind = iGive ? "give" : "play";
    const first = tapToPlay(card, lit);
    if (first) {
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
  const [scoresOpen, setScoresOpen] = useScoreCard(
    view.phase === "over" ? -1 : (view.lastRound?.round ?? 0),
    // Someone who dealt the next round while the last trick was showing has moved on.
    { wait: holding, show: view.phase === "roundOver" || view.phase === "over" },
  );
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
        quickPlay={quickPlay}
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

const SHOW_MS = 3000;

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
      className="fixed inset-x-0 bottom-0 z-10 mx-auto max-w-md rounded-t-3xl bg-card/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_20px_rgb(0_0_0/0.08)] ring-1 ring-ink/10 backdrop-blur"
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

const CONFETTI = ["bg-q-red", "bg-sun", "bg-leaf", "bg-lake", "bg-cream"];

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
            tone: "bg-night text-2xl",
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
