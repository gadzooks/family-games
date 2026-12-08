import {
  alreadyCalled,
  type BadamAction,
  type BadamView,
  type Card,
  currentPlayer,
  type LogEvent,
  legalCards,
} from "@fg/game-badam-saat";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Confetti } from "../../components/confetti";
import { Button } from "../../components/ui";
import { useDoubleTap } from "../../hooks/use-double-tap";
import { useRoom } from "../../store/room";
import type { GameProps } from "../types";
import { CardBack, cardLabel, seatColor } from "./cards";
import { type BadamEvent, badamEvents } from "./events";
import { Hand } from "./hand";
import { RoundSummary, ScoreCard } from "./summary";
import { Table } from "./table";

type Pick = { kind: "play" | "give" | "call"; card: Card };

export function BadamBoard({
  view,
  me,
  players,
  canAct,
  readOnly,
  sendAction,
}: GameProps<BadamView, BadamAction>) {
  const realName = (id: string) => players.find((p) => p.id === id)?.name ?? "?";
  const nameOf = (id: string) => (id === me && !readOnly ? "You" : realName(id));
  const showToast = useRoom((s) => s.showToast);
  const celebration = useBadamEvents(view);
  const events = celebration?.events ?? [];

  const seated = view.me !== null;
  const myTurn = seated && view.phase === "play" && currentPlayer(view) === view.me;
  const iOwe = seated && view.phase === "give" && !!view.give?.waiting.includes(me);
  const playable = myTurn ? legalCards(view.lanes, view.hand) : [];

  const callable = (card: Card) => {
    const owner = view.playedBy[card];
    return (
      canAct &&
      seated &&
      view.phase === "play" &&
      !!owner &&
      owner !== me &&
      !alreadyCalled(view.log, owner, card)
    );
  };

  // Tap-then-confirm, as in Qwixx: a tap only selects; the action bar sends it. A selection
  // that stops being valid (someone else moved) is simply ignored.
  const [rawPick, setPick] = useState<Pick | null>(null);
  const pick =
    rawPick &&
    ((rawPick.kind === "play" && playable.includes(rawPick.card)) ||
      (rawPick.kind === "give" && iOwe && view.hand.includes(rawPick.card)) ||
      (rawPick.kind === "call" && callable(rawPick.card)))
      ? rawPick
      : null;
  const toggle = (next: Pick) =>
    setPick(pick?.kind === next.kind && pick.card === next.card ? null : next);
  const send = (action: BadamAction) => {
    setPick(null);
    sendAction(action);
  };

  // A double tap on a card you could play (or owe) sends it straight away; a single tap
  // selects it and the action bar asks to confirm.
  const doubleTap = useDoubleTap();
  const tapOwn = (card: Card) => {
    if (!canAct) return;
    const kind = iOwe ? "give" : "play";
    // The second tap may land on a neighbouring card if the first moved things; the card
    // that was tapped first is the one meant.
    const first = doubleTap(card);
    if (first !== null && (kind === "give" || playable.includes(first))) {
      send({ type: kind, card: first });
      return;
    }
    if (kind === "play" && !playable.includes(card)) {
      showToast(`${cardLabel(card)} can't go down yet`, "hint");
      return;
    }
    toggle({ kind, card });
  };

  const showSummary = view.phase === "roundOver" || view.phase === "over";
  const [scoresOpen, setScoresOpen] = useScoreCard(view);

  return (
    <div className="flex flex-col gap-4">
      {celebration && <Banners key={celebration.id} events={events} nameOf={nameOf} />}
      {scoresOpen && <ScoreCard view={view} nameOf={nameOf} onClose={() => setScoresOpen(false)} />}
      <div className="flex items-center justify-between gap-2">
        <Seats view={view} nameOf={nameOf} />
        <button
          type="button"
          onClick={() => setScoresOpen(true)}
          className="shrink-0 rounded-full bg-white px-4 py-2 font-display font-bold ring-2 ring-ink/10"
        >
          📋 Scores
        </button>
      </div>
      <Table
        view={view}
        events={events}
        nameOf={nameOf}
        callable={callable}
        picked={pick?.kind === "call" ? pick.card : null}
        onPick={(card) => toggle({ kind: "call", card })}
        mine={canAct ? playable : []}
        onSlot={tapOwn}
      />
      <ActionBar
        view={view}
        me={me}
        pick={pick}
        myTurn={myTurn}
        iOwe={iOwe}
        playable={playable}
        canAct={canAct}
        readOnly={readOnly}
        nameOf={nameOf}
        send={send}
        onCancel={() => setPick(null)}
      />
      {showSummary ? (
        <RoundSummary view={view} nameOf={nameOf} />
      ) : (
        <>
          <Hand
            cards={view.hand}
            playable={playable}
            tappable={canAct && (myTurn || iOwe)}
            selected={pick && pick.kind !== "call" ? pick.card : null}
            onSelect={tapOwn}
          />
          <Activity view={view} me={me} nameOf={nameOf} />
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

/**
 * Whether the score card pop-up is open. It opens by itself when a round (or the game)
 * ends, once per round — not again on a reload while the summary is still showing.
 */
function useScoreCard(view: BadamView): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(false);
  const seen = useRef(view.lastRound?.round ?? 0);
  const ended = view.phase === "over" ? -1 : (view.lastRound?.round ?? 0);
  useEffect(() => {
    if (ended !== seen.current) {
      seen.current = ended;
      // A rematch starts with no finished round: nothing to show yet.
      if (ended !== 0) setOpen(true);
    }
  }, [ended]);
  return [open, setOpen];
}

const SHOW_MS = 3500;

/** The events of the latest change, kept for a few seconds so animations can play. */
function useBadamEvents(view: BadamView): { id: number; events: BadamEvent[] } | null {
  const prev = useRef(view);
  const nextId = useRef(0);
  const [current, setCurrent] = useState<{ id: number; events: BadamEvent[] } | null>(null);
  useEffect(() => {
    const events = badamEvents(prev.current, view);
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
 * The other players, kept small: a disc in their colour (the same colour as the dots on
 * the cards they played) with how many cards they have left. A ring marks whose go it is.
 * Names stay off the table on purpose — the bar below says whose turn it is.
 */
function Seats({ view, nameOf }: { view: BadamView; nameOf(id: string): string }) {
  const turn = view.phase === "play" ? currentPlayer(view) : null;
  const waiting = view.phase === "give" ? (view.give?.waiting ?? []) : [];
  const others = view.seats.filter((id) => id !== view.me);
  return (
    <ul className="flex flex-1 items-center justify-center gap-5" aria-label="Players">
      {others.map((id) => {
        const count = view.handCounts[id] ?? 0;
        const active = turn === id || waiting.includes(id);
        const ready = view.phase === "roundOver" && view.ready.includes(id);
        return (
          <li
            key={id}
            className="flex items-center gap-1.5"
            data-seat={id}
            data-active={active || undefined}
            title={nameOf(id)}
            aria-label={`${nameOf(id)}: ${count} cards${active ? ", their turn" : ""}`}
          >
            <span
              className={`flex size-7 items-center justify-center rounded-full font-display text-sm font-black text-white ring-offset-2 ring-offset-paper transition ${seatColor(view.seats, id)} ${
                active ? "ring-3 ring-sun motion-safe:animate-pulse" : ""
              }`}
            >
              {ready ? "✓" : nameOf(id).slice(0, 1).toUpperCase()}
            </span>
            <span className="flex items-center gap-0.5 text-sm font-bold text-ink/60 tabular-nums">
              <CardBack className="h-4 w-3" />
              {count}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function ActionBar({
  view,
  me,
  pick,
  myTurn,
  iOwe,
  playable,
  canAct,
  readOnly,
  nameOf,
  send,
  onCancel,
}: {
  view: BadamView;
  me: string;
  pick: Pick | null;
  myTurn: boolean;
  iOwe: boolean;
  playable: Card[];
  canAct: boolean;
  readOnly: boolean;
  nameOf(id: string): string;
  send(a: BadamAction): void;
  onCancel(): void;
}) {
  const yourMove =
    !readOnly &&
    (myTurn || iOwe || (view.phase === "roundOver" && !!view.me && !view.ready.includes(me)));
  const lit = yourMove || pick?.kind === "call";
  const confirm = (question: ReactNode, note: ReactNode, button: string, action: BadamAction) => (
    <Box lit={lit} badge={yourMove}>
      <p>
        <span className="font-display text-xl font-black">{question}</span>
        {note && (
          <>
            <br />
            <span className="text-sm text-ink/60">{note}</span>
          </>
        )}
      </p>
      <div className="flex w-full gap-2">
        <Button variant="secondary" className="flex-1" onClick={onCancel}>
          Change
        </Button>
        <Button className="flex-[2]" disabled={!canAct} onClick={() => send(action)}>
          {button}
        </Button>
      </div>
    </Box>
  );

  if (pick?.kind === "call") {
    const target = view.playedBy[pick.card] as string;
    return confirm(
      `Call ${nameOf(target)} on ${cardLabel(pick.card)}?`,
      "Right: everyone gives them a card. Wrong: no harm done.",
      "📣 Call",
      { type: "call", target, card: pick.card },
    );
  }
  if (pick?.kind === "play") {
    return confirm(`Play ${cardLabel(pick.card)}?`, null, `✓ Play ${cardLabel(pick.card)}`, {
      type: "play",
      card: pick.card,
    });
  }
  if (pick?.kind === "give" && view.give) {
    return confirm(
      `Give ${cardLabel(pick.card)} to ${nameOf(view.give.target)}?`,
      null,
      `🎁 Give ${cardLabel(pick.card)}`,
      { type: "give", card: pick.card },
    );
  }

  switch (view.phase) {
    case "play": {
      const turn = currentPlayer(view);
      if (!myTurn) {
        return (
          <Box lit={lit} badge={yourMove}>
            <p className="text-ink/60">
              Waiting for <strong className="text-ink">{nameOf(turn)}</strong>…
            </p>
            {view.me && view.log.some((e) => e.t === "play" && e.by !== me) && (
              <p className="text-xs text-ink/50">
                Spot a held-back card? Tap it on the table to call.
              </p>
            )}
          </Box>
        );
      }
      if (!view.lanes.H) {
        return (
          <Box lit={lit} badge={yourMove}>
            <p className="font-display text-xl font-black">You have 7♥ — you start!</p>
            <p className="text-sm text-ink/60">Double-tap it to open the round.</p>
          </Box>
        );
      }
      const risky = playable.length > 0;
      return (
        <Box lit={lit} badge={yourMove}>
          <p>
            <span className="font-display text-xl font-black">
              {risky ? "Double-tap a glowing card to play it" : "Nothing fits — pass"}
            </span>
            {risky && (
              <>
                <br />
                <span className="text-sm text-ink/60">
                  …or hold back — risky if someone calls you on it.
                </span>
              </>
            )}
          </p>
          <Button
            variant="secondary"
            className={`w-full ${risky ? "text-berry ring-berry/40" : ""}`}
            disabled={!canAct}
            onClick={() => send({ type: "pass" })}
          >
            {risky ? "🤫 Pass anyway" : "Pass"}
          </Button>
        </Box>
      );
    }
    case "give": {
      const give = view.give;
      if (!give) return null;
      if (iOwe) {
        return (
          <Box lit={lit} badge={yourMove}>
            <p className="font-display text-xl font-black">{nameOf(give.target)} got caught! 📣</p>
            <p className="text-sm text-ink/60">Double-tap a card in your hand to give them.</p>
          </Box>
        );
      }
      return (
        <Box lit={lit} badge={yourMove}>
          <p className="text-ink/60">
            {give.target === me ? (
              <strong className="text-berry">You got caught holding back! </strong>
            ) : null}
            Waiting for <strong className="text-ink">{give.waiting.map(nameOf).join(", ")}</strong>{" "}
            to give {give.target === me ? "you" : nameOf(give.target)} a card…
          </p>
        </Box>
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

/** "End game", with a second tap to confirm: it ends the evening's game for everyone. */
function EndGame({ disabled, onEnd }: { disabled: boolean; onEnd(): void }) {
  const [sure, setSure] = useState(false);
  if (!sure) {
    return (
      <Button
        variant="secondary"
        className="w-full"
        disabled={disabled}
        onClick={() => setSure(true)}
      >
        🏁 End game
      </Button>
    );
  }
  return (
    <div className="flex w-full gap-2">
      <Button variant="secondary" className="flex-1" onClick={() => setSure(false)}>
        Keep playing
      </Button>
      <Button className="flex-1 bg-berry hover:bg-berry/85" disabled={disabled} onClick={onEnd}>
        End for everyone
      </Button>
    </div>
  );
}

/**
 * The action area; it lights up when it's on you. Its minimum height keeps the hand below
 * from jumping when a tap swaps the message, so a double tap lands on the same card.
 */
function Box({ lit, badge, children }: { lit: boolean; badge: boolean; children: ReactNode }) {
  return (
    <div
      className={`relative flex min-h-40 flex-col items-center justify-center gap-3 rounded-2xl p-4 text-center ring-2 transition ${
        lit ? "bg-sun/15 ring-sun" : "bg-white ring-ink/10"
      }`}
      data-action-bar=""
    >
      {badge && (
        <span className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-full bg-sun px-3 py-0.5 font-display text-xs font-black tracking-wide uppercase">
          Your move
        </span>
      )}
      {children}
    </div>
  );
}

/** The last thing that happened, in one quiet line. */
function Activity({
  view,
  me,
  nameOf,
}: {
  view: BadamView;
  me: string;
  nameOf(id: string): string;
}) {
  const latest = view.log.at(-1);
  if (!latest) return null;
  const text = (e: LogEvent) => {
    switch (e.t) {
      case "play":
        return `${nameOf(e.by)} played ${cardLabel(e.card)}`;
      case "pass":
        return `${nameOf(e.by)} passed`;
      case "call":
        return `📣 ${nameOf(e.by)} called ${nameOf(e.target)} on ${cardLabel(e.card)} — ${
          e.correct ? "✅ caught!" : "❌ wrong"
        }`;
      case "give":
        return `🎁 ${nameOf(e.from)} gave ${e.to === me ? "you" : nameOf(e.to)} ${
          e.card ? cardLabel(e.card) : "a card"
        }`;
    }
  };
  return <p className="px-1 text-center text-sm text-ink/60">{text(latest)}</p>;
}

const CONFETTI = ["bg-q-red", "bg-sun", "bg-leaf", "bg-lake", "bg-paper"];

/** Big moments: calls (with a rubber stamp), someone going out, and the winner. */
function Banners({ events, nameOf }: { events: BadamEvent[]; nameOf(id: string): string }) {
  const lines = events.flatMap(
    (e): { key: string; text: string; tone: string; stamp?: string }[] => {
      switch (e.type) {
        case "call":
          return [
            {
              key: `call${e.card}`,
              text: `📣 ${nameOf(e.by)} called ${nameOf(e.target)} on ${cardLabel(e.card)}`,
              tone: e.correct ? "bg-leaf" : "bg-ink",
              stamp: e.correct ? "CAUGHT!" : "WRONG",
            },
          ];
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
    },
  );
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
            {l.stamp && (
              <span
                className={`absolute -top-4 -right-3 rotate-12 rounded-lg border-4 bg-paper px-2 py-0.5 text-lg tracking-widest motion-safe:animate-stamp ${
                  l.stamp === "CAUGHT!" ? "border-leaf text-leaf" : "border-berry text-berry"
                }`}
              >
                {l.stamp}
              </span>
            )}
          </p>
        ))}
      </div>
    </>
  );
}
