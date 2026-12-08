import {
  alreadyCalled,
  type BadamAction,
  type BadamView,
  type Card,
  currentPlayer,
  type LogEvent,
  legalCards,
} from "@fg/game-badam-saat";
import { type ButtonHTMLAttributes, type ReactNode, useEffect, useRef, useState } from "react";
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
        <Hand
          cards={view.hand}
          playable={playable}
          mode={!canAct ? "idle" : iOwe ? "give" : myTurn ? "play" : "idle"}
          selected={pick && pick.kind !== "call" ? pick.card : null}
          onSelect={tapOwn}
        />
      )}
      <Dock view={view} nameOf={nameOf} onScores={() => setScoresOpen(true)} />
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
  const waiting = view.phase === "give" ? (view.give?.waiting ?? []) : [];
  return (
    <nav
      aria-label="Players"
      className="fixed inset-x-0 bottom-0 z-10 mx-auto max-w-md rounded-t-3xl bg-white/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_20px_rgb(0_0_0/0.08)] ring-1 ring-ink/10 backdrop-blur"
      data-dock=""
    >
      <ul className="flex h-[4.25rem] items-center justify-center gap-1 px-[4.75rem]">
        {view.seats.map((id) => {
          const count = view.handCounts[id] ?? 0;
          const active = turn === id || waiting.includes(id);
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
function moveText(e: LogEvent, me: string, nameOf: (id: string) => string): string {
  switch (e.t) {
    case "play":
      return `${nameOf(e.by)} played ${cardLabel(e.card)}`;
    case "pass":
      return `${nameOf(e.by)} passed`;
    case "call":
      return `📣 ${nameOf(e.by)} called ${nameOf(e.target)} on ${cardLabel(e.card)} — ${
        e.correct ? "caught!" : "wrong"
      }`;
    case "give":
      return `🎁 ${nameOf(e.from)} gave ${e.to === me ? "you" : nameOf(e.to)} ${
        e.card ? cardLabel(e.card) : "a card"
      }`;
  }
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
  const latest = view.log.at(-1);
  const lastMove = latest ? moveText(latest, me, nameOf) : null;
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

  if (pick?.kind === "call") {
    const target = view.playedBy[pick.card] as string;
    return confirm(
      `Call ${nameOf(target)} on ${cardLabel(pick.card)}?`,
      "A wrong call costs nothing",
      "📣 Call",
      { type: "call", target, card: pick.card },
    );
  }
  if (pick?.kind === "play") {
    return confirm(`Play ${cardLabel(pick.card)}?`, "or double-tap next time", "✓ Play", {
      type: "play",
      card: pick.card,
    });
  }
  if (pick?.kind === "give" && view.give) {
    return confirm(`Give ${cardLabel(pick.card)}?`, `to ${nameOf(view.give.target)}`, "🎁 Give", {
      type: "give",
      card: pick.card,
    });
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
      if (!view.lanes.H) return line("You start with 7♥!", "Double-tap it to open the round");
      const risky = playable.length > 0;
      return line(
        "Your turn",
        risky ? "Double-tap a glowing card" : "Nothing fits — pass",
        <SmallButton
          primary={!risky}
          className={risky ? "text-berry ring-berry/40" : ""}
          disabled={!canAct}
          onClick={() => send({ type: "pass" })}
        >
          {risky ? "🤫 Pass" : "Pass"}
        </SmallButton>,
      );
    }
    case "give": {
      const give = view.give;
      if (!give) return null;
      if (iOwe) return line(`${nameOf(give.target)} got caught! 📣`, "Double-tap a card to give");
      return line(
        give.target === me ? "You got caught! 📣" : "Giving cards…",
        `Waiting for ${give.waiting.map(nameOf).join(", ")}`,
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
 * The action area during play: one line of what's happening plus its buttons, always the
 * same height, so the table above and the hand below never move. (A jump between the two
 * taps of a double tap would land the second tap on a different card.)
 */
function Line({
  lit,
  badge,
  title,
  note,
  children,
}: {
  lit: boolean;
  badge: boolean;
  title: ReactNode;
  note: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div
      className={`relative flex h-16 shrink-0 items-center gap-2 rounded-2xl px-3 ring-2 transition ${
        lit ? "bg-sun/15 ring-sun" : "bg-white ring-ink/10"
      }`}
      data-action-bar=""
    >
      {badge && <YourMove />}
      <p className="flex min-w-0 flex-1 flex-col leading-tight">
        <span className="truncate font-display text-lg font-black">{title}</span>
        <span className="truncate text-sm text-ink/60">{note}</span>
      </p>
      {children && <div className="flex shrink-0 gap-1.5">{children}</div>}
    </div>
  );
}

/** Between rounds there's room to spare: a roomier box with full-width buttons. */
function Box({ lit, badge, children }: { lit: boolean; badge: boolean; children: ReactNode }) {
  return (
    <div
      className={`relative flex flex-col items-center justify-center gap-3 rounded-2xl p-4 text-center ring-2 transition ${
        lit ? "bg-sun/15 ring-sun" : "bg-white ring-ink/10"
      }`}
      data-action-bar=""
    >
      {badge && <YourMove />}
      {children}
    </div>
  );
}

function YourMove() {
  return (
    <span className="absolute -top-2.5 left-1/2 -translate-x-1/2 rounded-full bg-sun px-3 py-0.5 font-display text-[11px] font-black tracking-wide uppercase">
      Your move
    </span>
  );
}

function SmallButton({
  primary = false,
  className = "",
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { primary?: boolean }) {
  return (
    <button
      type="button"
      className={`rounded-xl px-3.5 py-2.5 font-display text-base font-bold transition active:scale-[0.97] disabled:opacity-40 ${
        primary ? "bg-ink text-paper" : "bg-white ring-2 ring-ink/15"
      } ${className}`}
      {...rest}
    />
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
