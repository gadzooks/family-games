import {
  type Card,
  currentPlayer,
  legalCards,
  type MendiAction,
  type MendiView,
  partnerOf,
  suitOf,
  type Team,
  teamMembers,
  teamOf,
  teamOfSeat,
  tensNeeded,
  trumpMaker,
} from "@fg/game-mendicot";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Confetti } from "../../components/confetti";
import { Button } from "../../components/ui";
import { useAutoAction } from "../../hooks/use-auto-action";
import { useDoubleTap } from "../../hooks/use-double-tap";
import { type GameKeys, moveCursor, useGameKeys } from "../../hooks/use-game-keys";
import { useQuickPlay } from "../../hooks/use-quick-play";
import { useRoom } from "../../store/room";
import { Box, EndGame, Line, SmallButton } from "../shared/action-bar";
import { cardLabel, SUIT_GLYPH, SUITS, type Suit, seatColor } from "../shared/cards";
import { Hand } from "../shared/hand";
import type { GameProps } from "../types";
import { handSuits, type MendiEvent, mendiEvents, myTeam, tableTrick, teamName } from "./logic";
import { HandSummary, ScoreCard } from "./summary";
import { Table, TenChip } from "./table";

/** This board's keyboard shortcuts (also listed in the shortcuts dialog, H). */
export const mendiKeys = {
  pick: { keys: ["←", "→"], does: "Pick trumps or a card to play" },
  play: { keys: ["Enter"], does: "Play it, or deal the next hand" },
} satisfies GameKeys;

/**
 * Mendicot for a phone: the felt with the trick (partner across, opponents either side),
 * the centre pile and the trump badge; a one-line action bar; your hand as a fan; and a
 * dock with each team's tens and Kots. (The dock leaves room at the sides for the room's
 * reactions and chat buttons, so the score card opens from the felt instead.)
 */
export function MendiBoard({
  view,
  me,
  players,
  canAct,
  readOnly,
  sendAction,
  quickPlay,
}: GameProps<MendiView, MendiAction>) {
  const realName = (id: string) => players.find((p) => p.id === id)?.name ?? "?";
  const nameOf = (id: string) => (id === me && !readOnly ? "You" : realName(id));
  const showToast = useRoom((s) => s.showToast);
  const celebration = useMendiEvents(view);

  const seated = view.me !== null;
  const myTurn = seated && view.phase === "play" && currentPlayer(view) === view.me;
  const playable = myTurn ? legalCards(view.cards, view.trick) : [];

  // Tap-then-confirm: a tap selects and the action bar plays it; a double tap plays at once.
  const [rawPick, setPick] = useState<Card | null>(null);
  const pick = rawPick && playable.includes(rawPick) ? rawPick : null;
  const send = (action: MendiAction) => {
    setPick(null);
    // Only one card you could play? Then there's nothing to undo.
    sendAction(action, { forced: action.type === "play" && playable.length === 1 });
  };
  const doubleTap = useDoubleTap();
  const tapOwn = (card: Card) => {
    if (!canAct) return;
    if (view.phase === "trump") {
      showToast(
        trumpMaker(view) === me ? "Choose trumps on the table" : "Trumps are being chosen",
        "hint",
      );
      return;
    }
    // Quick play: one tap is enough.
    const first = quickPlay ? card : doubleTap(card);
    if (first !== null && playable.includes(first)) {
      send({ type: "play", card: first });
      return;
    }
    if (!myTurn) {
      showToast(`It's ${nameOf(currentPlayer(view))}'s turn`, "hint");
      return;
    }
    if (!playable.includes(card)) {
      showToast(
        `Follow ${SUIT_GLYPH[suitOf(view.trick[0]?.card ?? card)]} — play a glowing card`,
        "hint",
      );
      return;
    }
    setPick(pick === card ? null : card);
  };

  const showSummary = view.phase === "handOver" || view.phase === "over";
  const [scoresOpen, setScoresOpen] = useScoreCard(view);
  const choosing = view.phase === "trump" && trumpMaker(view) === me;
  const handMode = !canAct ? "idle" : myTurn ? "play" : choosing ? "give" : "idle";

  // Quick play: when there's only one card you could play, it goes.
  const [onlyCard] = playable;
  const auto =
    quickPlay && canAct && playable.length === 1 && onlyCard
      ? ({ type: "play", card: onlyCard } as const)
      : null;
  useAutoAction(JSON.stringify(view), auto, (a) => sendAction(a, { forced: true }));

  // Keyboard: ← → go through the suits (choosing trumps) or the cards you could play;
  // Enter does it, or deals the next hand.
  const onTable = choosing && canAct;
  const [rawCursor, setCursor] = useState<string | null>(null);
  const cursor = onTable && rawCursor ? rawCursor : null;
  useGameKeys(
    mendiKeys,
    {
      pick: onTable
        ? moveCursor<string>(SUITS, cursor, setCursor)
        : moveCursor(playable, pick, setPick),
      play: () => {
        if (onTable && cursor) send({ type: "trump", suit: cursor as Suit });
        else if (pick) send({ type: "play", card: pick });
        else if (view.phase === "handOver" && seated && !view.ready.includes(me)) {
          send({ type: "ready" });
        }
      },
    },
    canAct && !readOnly,
  );

  return (
    <div className="-mt-3 flex flex-col gap-2.5">
      {celebration && (
        <Banners
          key={celebration.id}
          events={celebration.events}
          view={view}
          me={me}
          nameOf={nameOf}
        />
      )}
      {scoresOpen && (
        <ScoreCard view={view} me={me} nameOf={nameOf} onClose={() => setScoresOpen(false)} />
      )}
      {showSummary ? (
        <HandSummary view={view} me={me} nameOf={nameOf} onScores={() => setScoresOpen(true)} />
      ) : (
        <Table
          view={view}
          me={me}
          nameOf={nameOf}
          canAct={canAct}
          onTrump={(suit) => send({ type: "trump", suit })}
          onScores={() => setScoresOpen(true)}
          cursor={cursor}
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
      {!showSummary && (
        <Hand
          cards={view.cards}
          playable={playable}
          mode={handMode}
          selected={pick}
          onSelect={tapOwn}
          aceHigh
          suits={handSuits(view.trump)}
        />
      )}
      <Dock view={view} me={me} nameOf={nameOf} />
    </div>
  );
}

// ---------------------------------------------------------------------------

/**
 * The score card opens by itself at the end of every hand (and of the game), once per
 * hand — not again on a reload while the hand summary is still showing.
 */
function useScoreCard(view: MendiView): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(false);
  const ended = view.phase === "over" ? -1 : view.results.length;
  const seen = useRef(ended);
  useEffect(() => {
    if (ended !== seen.current) {
      seen.current = ended;
      // A rematch starts with no finished hand: nothing to show yet.
      if (ended !== 0) setOpen(true);
    }
  }, [ended]);
  return [open, setOpen];
}

const SHOW_MS = 3000;

/** The events of the latest change, kept for a few seconds so banners can show. */
function useMendiEvents(view: MendiView): { id: number; events: MendiEvent[] } | null {
  const prev = useRef(view);
  const nextId = useRef(0);
  const [current, setCurrent] = useState<{ id: number; events: MendiEvent[] } | null>(null);
  useEffect(() => {
    const events = mendiEvents(prev.current, view);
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
 * The dock: one panel per team — its players (whoever the game is waiting on ringed), the
 * tens it has caught this hand out of the ones it needs, and its Kots.
 */
function Dock({ view, me, nameOf }: { view: MendiView; me: string; nameOf(id: string): string }) {
  const waiting =
    view.phase === "play"
      ? [currentPlayer(view)]
      : view.phase === "trump"
        ? [trumpMaker(view)]
        : view.phase === "handOver"
          ? view.seats.filter((p) => !view.ready.includes(p))
          : [];
  const mine = myTeam(view, me);
  const dealerTeam = teamOfSeat(view.dealer);
  return (
    <nav
      aria-label="Teams"
      className="fixed inset-x-0 bottom-0 z-10 mx-auto max-w-md rounded-t-3xl bg-white/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_20px_rgb(0_0_0/0.08)] ring-1 ring-ink/10 backdrop-blur"
      data-dock=""
    >
      <ul className="flex h-[4.5rem] items-stretch gap-1.5 px-[4.75rem] py-1.5">
        {([mine, 1 - mine] as Team[]).map((team) => {
          const need = tensNeeded(team, dealerTeam);
          const caught = view.tens[team];
          return (
            <li
              key={team}
              className={`flex min-w-0 flex-1 flex-col justify-between rounded-xl px-1.5 py-1 ${
                team === mine ? "bg-lake/10 ring-1 ring-lake/30" : "bg-ink/5"
              }`}
              data-team={team}
              aria-label={`${teamName(view, me, team, nameOf)}: ${caught.length} of ${need} tens, ${view.kots[team]} Kots`}
            >
              <div className="flex items-center gap-1">
                {teamMembers(view.seats, team).map((id) => {
                  const active = waiting.includes(id);
                  const ready = view.phase === "handOver" && view.ready.includes(id);
                  return (
                    <span
                      key={id}
                      title={nameOf(id)}
                      data-seat={id}
                      data-active={active || undefined}
                      className={`flex size-6 shrink-0 items-center justify-center rounded-full font-display text-[10px] font-black text-white ${seatColor(view.seats, id)} ${
                        active ? "ring-3 ring-sun motion-safe:animate-pulse" : ""
                      }`}
                    >
                      {ready ? "✓" : id === me ? "You" : nameOf(id).slice(0, 1).toUpperCase()}
                    </span>
                  );
                })}
                <span className="ml-auto font-display text-sm font-black tabular-nums" title="Kots">
                  👑{view.kots[team]}
                </span>
              </div>
              <span
                className={`font-display text-sm leading-none font-bold whitespace-nowrap ${
                  caught.length >= need ? "text-leaf" : "text-ink/60"
                }`}
                data-tens={caught.length}
              >
                <strong className="text-lg">{caught.length}</strong>/{need} tens
              </span>
            </li>
          );
        })}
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
  view: MendiView;
  me: string;
  pick: Card | null;
  myTurn: boolean;
  canAct: boolean;
  readOnly: boolean;
  nameOf(id: string): string;
  send(a: MendiAction): void;
  onCancel(): void;
}) {
  // Quick play plays on one tap, so the hints say "Tap".
  const tap = useQuickPlay() ? "Tap" : "Double-tap";
  const maker = trumpMaker(view);
  const yourMove =
    !readOnly &&
    (myTurn ||
      (view.phase === "trump" && maker === me) ||
      (view.phase === "handOver" && !!view.me && !view.ready.includes(me)));
  const line = (title: ReactNode, note: ReactNode, buttons?: ReactNode) => (
    <Line lit={yourMove} badge={yourMove} title={title} note={note}>
      {buttons}
    </Line>
  );

  if (pick) {
    return line(
      `Play ${cardLabel(pick)}?`,
      tap === "Tap" ? "Enter plays it" : "or double-tap next time",
      <>
        <SmallButton onClick={onCancel}>Change</SmallButton>
        <SmallButton primary disabled={!canAct} onClick={() => send({ type: "play", card: pick })}>
          ✓ Play
        </SmallButton>
      </>,
    );
  }

  switch (view.phase) {
    case "trump":
      return maker === me
        ? line("Choose trumps", "From these 5 cards — the other 8 come next")
        : line(
            <>
              Dealing<span className="motion-safe:animate-pulse">…</span>
            </>,
            `${nameOf(maker)} picks trumps, then you get 8 more`,
          );
    case "play": {
      const partner = view.me ? partnerOf(view.seats, me) : null;
      const hot = view.streak && view.pile.length > 0 ? view.streak : null;
      const pileNote = hot
        ? `${nameOf(hot)} take${hot === me ? "" : "s"} the pile if ${hot === me ? "you win" : "they win"} again`
        : null;
      const { winner } = tableTrick(view);
      if (!myTurn) {
        return line(
          <>
            {currentPlayer(view) === partner ? "Partner " : ""}
            {nameOf(currentPlayer(view))}'s turn
            <span className="motion-safe:animate-pulse">…</span>
          </>,
          pileNote ?? (winner ? `${nameOf(winner)} won the last trick` : "Catch the tens!"),
        );
      }
      const led = view.trick[0];
      return line(
        view.trick.length === 0 ? "Your lead" : "Your turn",
        led
          ? `Follow ${SUIT_GLYPH[suitOf(led.card)]} if you can`
          : (pileNote ?? `${tap} any card to lead`),
      );
    }
    case "handOver": {
      const end = view.me && <EndGame disabled={!canAct} onEnd={() => send({ type: "finish" })} />;
      if (view.me && !view.ready.includes(me)) {
        return (
          <Box lit={yourMove} badge={yourMove}>
            <Button className="w-full" disabled={!canAct} onClick={() => send({ type: "ready" })}>
              Deal hand {view.hand + 1} ▶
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

/** Big moments only: a pile with tens taken, a Kot, and the winner. */
function Banners({
  events,
  view,
  me,
  nameOf,
}: {
  events: MendiEvent[];
  view: MendiView;
  me: string;
  nameOf(id: string): string;
}) {
  const mine = myTeam(view, me);
  const lines = events.flatMap((e): { key: string; body: ReactNode; tone: string }[] => {
    switch (e.type) {
      case "pile":
        return e.tens.length
          ? [
              {
                key: `pile-${e.by}`,
                body: (
                  <span className="flex flex-wrap items-center justify-center gap-1.5">
                    {nameOf(e.by)} take{e.by === me ? "" : "s"}
                    {e.tens.map((t) => (
                      <TenChip key={t} card={t} />
                    ))}
                  </span>
                ),
                tone: view.me && teamOf(view.seats, e.by) === mine ? "bg-leaf" : "bg-berry",
              },
            ]
          : [];
      case "hand":
        return e.result.kot
          ? [
              {
                key: "kot",
                body: `👑 Kot for ${teamName(view, me, e.result.winner, nameOf)}!`,
                tone: "bg-ink text-2xl",
              },
            ]
          : [];
      case "win":
        return [
          {
            key: "win",
            body:
              e.teams.length === 2
                ? "It's a tie!"
                : `🏆 ${teamName(view, me, e.teams[0] as Team, nameOf)} win!`,
            tone: "bg-ink text-2xl",
          },
        ];
      default:
        return [];
    }
  });
  if (lines.length === 0) return null;
  const party = events.some(
    (e) => (e.type === "win" && e.teams.length === 1) || (e.type === "hand" && e.result.kot),
  );
  return (
    <>
      {party && <Confetti colors={CONFETTI} />}
      <div
        role="status"
        className="pointer-events-none fixed inset-x-0 top-1/3 z-30 flex flex-col items-center gap-2 px-4"
      >
        {lines.map((l) => (
          <div
            key={l.key}
            className={`rounded-2xl px-5 py-3 text-center font-display font-black text-white shadow-xl motion-safe:animate-banner-pop ${l.tone}`}
          >
            {l.body}
          </div>
        ))}
      </div>
    </>
  );
}
