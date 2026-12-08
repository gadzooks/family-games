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
import { RoundSummary, ScoresByRound } from "./summary";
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
    if (kind === "play" && !playable.includes(card)) {
      showToast(`${cardLabel(card)} can't go down yet`, "hint");
      return;
    }
    if (doubleTap(card)) send({ type: kind, card });
    else toggle({ kind, card });
  };

  const showSummary = view.phase === "roundOver" || view.phase === "over";

  return (
    <div className="flex flex-col gap-4">
      {celebration && <Banners key={celebration.id} events={events} nameOf={nameOf} />}
      <Seats view={view} nameOf={nameOf} />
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
          <ScoresByRound view={view} nameOf={nameOf} />
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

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

/** Everyone around the table: colour dot, cards left, whose turn, what they did last. */
function Seats({ view, nameOf }: { view: BadamView; nameOf(id: string): string }) {
  const turn = view.phase === "play" ? currentPlayer(view) : null;
  const waiting = view.phase === "give" ? (view.give?.waiting ?? []) : [];
  return (
    <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Players">
      {view.seats.map((id) => {
        const count = view.handCounts[id] ?? 0;
        const active = turn === id || waiting.includes(id);
        const last = lastMove(view.log, id);
        return (
          <li
            key={id}
            className={`flex items-center gap-2 rounded-2xl bg-white p-2 ring-2 transition ${
              active ? "ring-sun shadow-md" : "ring-ink/5"
            }`}
            data-seat={id}
            data-active={active || undefined}
          >
            <span
              className={`flex size-8 shrink-0 items-center justify-center rounded-full font-display font-black text-white ${seatColor(view.seats, id)}`}
            >
              {nameOf(id).slice(0, 1).toUpperCase()}
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate font-display text-sm font-bold">{nameOf(id)}</span>
              <span className="truncate text-xs text-ink/55">
                {view.phase === "roundOver"
                  ? view.ready.includes(id)
                    ? "✓ ready"
                    : ""
                  : turn === id
                    ? "🎴 turn"
                    : waiting.includes(id)
                      ? "giving a card"
                      : last}
              </span>
            </span>
            <span className="flex items-center" title={`${count} cards`}>
              {Array.from({ length: Math.min(count, 4) }, (_, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: identical card backs.
                <CardBack key={i} className={`h-6 w-4 ${i ? "-ml-3" : ""}`} />
              ))}
              <span className="ml-1 font-display text-sm font-black tabular-nums">{count}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function lastMove(log: LogEvent[], id: string): string {
  for (let i = log.length - 1; i >= 0; i--) {
    const e = log[i] as LogEvent;
    if (e.t === "play" && e.by === id) return `played ${cardLabel(e.card)}`;
    if (e.t === "pass" && e.by === id) return "passed";
  }
  return "";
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
      if (view.me && !view.ready.includes(me)) {
        return (
          <Box lit={lit} badge={yourMove}>
            <Button className="w-full" disabled={!canAct} onClick={() => send({ type: "ready" })}>
              Deal round {view.round + 1} ▶
            </Button>
          </Box>
        );
      }
      const notReady = view.seats.filter((p) => !view.ready.includes(p));
      return (
        <Box lit={lit} badge={yourMove}>
          <p className="text-ink/60">
            Waiting for: <strong className="text-ink">{notReady.map(nameOf).join(", ")}</strong>
          </p>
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

/** The action area; it lights up when it's on you. */
function Box({ lit, badge, children }: { lit: boolean; badge: boolean; children: ReactNode }) {
  return (
    <div
      className={`relative flex min-h-24 flex-col items-center justify-center gap-3 rounded-2xl p-4 text-center ring-2 transition ${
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

/** The last few things that happened, newest first — handy for following fast bots. */
function Activity({
  view,
  me,
  nameOf,
}: {
  view: BadamView;
  me: string;
  nameOf(id: string): string;
}) {
  const recent = view.log.slice(-3).reverse();
  if (recent.length === 0) return null;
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
  return (
    <ol className="flex flex-col gap-0.5 px-1 text-sm text-ink/60" aria-label="Recent moves">
      {recent.map((e, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a moving window over the log.
        <li key={view.log.length - i} className={i === 0 ? "font-semibold text-ink" : ""}>
          {text(e)}
        </li>
      ))}
    </ol>
  );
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
