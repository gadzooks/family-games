import {
  ARM_LEN,
  cellAt,
  currentPlayer,
  type Die as DieIndex,
  HOME,
  LOOP,
  legalMoves,
  loopCell,
  moverOf,
  OFF,
  partnerOf,
  SAFE_SQUARES,
  type SariAction,
  type SariEvent,
  type SariMove,
  type SariView,
} from "@fg/game-saripat";
import { type CSSProperties, useEffect, useMemo, useState } from "react";
import { useAutoAction } from "../../hooks/use-auto-action";
import { type GameKeys, moveCursor, useGameKeys } from "../../hooks/use-game-keys";
import { Die } from "../qwixx/dice";
import type { DieTiming } from "../qwixx/roll";
import type { GameProps } from "../types";
import { quickMove } from "./quick";

// Saripat board. The rules package owns the geometry (which grid cell each step is on);
// this file only draws it: a 19×19 cloth cross, tokens placed on top in grid units so
// they can slide from square to square.

const N = 19;
/** Seat colours (same order as the card games' seat dots), as CSS colours. */
const SEAT_HUES = [
  "var(--color-lake)",
  "var(--color-berry)",
  "var(--color-leaf)",
  "var(--color-sun)",
];
const SEAT_NAMES = ["blue", "pink", "green", "yellow"];

/** A point in grid units (0–19 each way); a cell's centre is (r + 0.5, c + 0.5). */
interface Pt {
  y: number;
  x: number;
}
/** A quarter turn, the same one the rules use for the arms, in grid units. */
const turn = ({ y, x }: Pt): Pt => ({ y: N - x, x: y });
const turned = (p: Pt, times: number): Pt => {
  let out = p;
  for (let i = 0; i < times % 4; i++) out = turn(out);
  return out;
};
const centreOf = (cell: { r: number; c: number }): Pt => ({ y: cell.r + 0.5, x: cell.c + 0.5 });

/** Off-board tokens wait in the corner beside their arm's entry: 4 slots per arm. */
const YARD: Pt[] = [
  { y: 13.5, x: 13.5 },
  { y: 13.5, x: 16.5 },
  { y: 16.5, x: 13.5 },
  { y: 16.5, x: 16.5 },
];
/** Finished tokens sit in their arm's triangle of the centre square. */
const HOME_SLOTS: Pt[] = [
  { y: 10.55, x: 8.85 },
  { y: 10.55, x: 10.15 },
  { y: 10.1, x: 9.5 },
  { y: 10.7, x: 9.5 },
];
/** Where several tokens share a square, they shuffle apart a little. */
const SPREAD: Pt[][] = [
  [{ y: 0, x: 0 }],
  [
    { y: -0.17, x: -0.17 },
    { y: 0.17, x: 0.17 },
  ],
  [
    { y: -0.2, x: 0 },
    { y: 0.17, x: -0.2 },
    { y: 0.17, x: 0.2 },
  ],
  [
    { y: -0.2, x: -0.2 },
    { y: -0.2, x: 0.2 },
    { y: 0.2, x: -0.2 },
    { y: 0.2, x: 0.2 },
  ],
];

const pct = (v: number) => `${(v / N) * 100}%`;

/** Timing for one die's tumble: short and the same every time. */
const tumble = (i: number, rolls: number): DieTiming => ({
  delayMs: i * 60,
  durationMs: 850,
  straggler: false,
  turnsX: 2,
  turnsY: rolls % 2 ? 1 : -1,
  tilt: i ? 6 : -5,
  lift: 14,
});

/** This board's keyboard shortcuts (also listed in the shortcuts dialog, H). */
export const sariKeys = {
  roll: { keys: ["R"], does: "Roll the dice" },
  pick: { keys: ["←", "→"], does: "Pick a token to move" },
  move: { keys: ["Enter"], does: "Move it" },
  die: { keys: ["1", "2"], does: "Use the first or second die" },
} satisfies GameKeys;

export function SariBoard({
  view,
  me,
  players,
  canAct,
  readOnly,
  sendAction,
  quickPlay,
}: GameProps<SariView, SariAction>) {
  const nameOf = (id: string) =>
    id === me && !readOnly ? "You" : (players.find((p) => p.id === id)?.name ?? "?");
  const seatIndex = (id: string) => Math.max(0, view.seats.indexOf(id));
  const hue = (id: string) => SEAT_HUES[seatIndex(id) % 4] as string;
  const armSeat = (arm: number) => view.arms.indexOf(arm);

  const onTurn = view.phase !== "over" ? currentPlayer(view) : null;
  const myTurn = onTurn === me;
  const moves = myTurn && canAct ? legalMoves(view) : [];

  // Which die a tapped token uses, when both could move it.
  const [chosen, setChosen] = useState<DieIndex>(0);
  const free = ([0, 1] as const).filter((d) => !view.used[d] && moves.some((m) => m.die === d));
  const die: DieIndex | null = free.includes(chosen) ? chosen : (free[0] ?? null);

  // The dice tumble for a moment after each roll; tokens wait until they've landed.
  const [rolling, setRolling] = useState(false);
  useEffect(() => {
    if (view.rolls === 0) return;
    setRolling(true);
    const t = setTimeout(() => setRolling(false), 950);
    return () => clearTimeout(t);
  }, [view.rolls]);

  /** The move a tap on this token makes: with the chosen die if it can, else the other. */
  const moveFor = (owner: string, token: number): SariMove | undefined => {
    const mine = moves.filter((m) => m.owner === owner && m.token === token);
    return mine.find((m) => m.die === die) ?? mine[0];
  };
  const play = (m: SariMove) =>
    sendAction(
      { type: "move", owner: m.owner, token: m.token, die: m.die },
      { forced: moves.length === 1 },
    );

  const roll = () => myTurn && view.phase === "roll" && sendAction({ type: "roll" });

  // Quick play rolls for you, and makes the move when there's only one (after the dice land).
  const auto = quickPlay && canAct && !rolling ? quickMove(view, me, moves) : null;
  useAutoAction(`${view.rolls}:${view.log.length}:${view.used.join()}`, auto, (a) =>
    sendAction(a, { forced: true }),
  );

  // Keyboard: ← → go through the tokens you can move, Enter moves the highlighted one,
  // 1 / 2 pick a die, R rolls.
  const movable = rolling ? [] : [...new Set(moves.map((m) => `${m.owner}:${m.token}`))];
  const [rawCursor, setCursor] = useState<string | null>(null);
  const cursor = rawCursor && movable.includes(rawCursor) ? rawCursor : null;
  useGameKeys(
    sariKeys,
    {
      pick: moveCursor(movable, cursor, setCursor),
      move: () => {
        const [owner, token] = (cursor ?? "").split(":");
        const m = owner ? moveFor(owner, Number(token)) : undefined;
        if (m) play(m);
      },
      die: (key) => {
        const die = key === "1" ? 0 : 1;
        if (free.includes(die)) setChosen(die);
      },
      roll,
    },
    canAct && !readOnly,
  );

  // The last roll stays on the table (dice go back to null when a turn passes).
  const lastRoll = [...view.log].reverse().find((e) => e.t === "roll");
  const shown = view.dice ?? (lastRoll?.t === "roll" ? lastRoll.dice : null);

  // Where each token is drawn, and how many share its square.
  const placed = useMemo(() => {
    const out: { owner: string; token: number; at: number; pt: Pt; key: string }[] = [];
    view.seats.forEach((owner, seat) => {
      const arm = view.arms[seat] as number;
      let homeSlot = 0;
      (view.tokens[owner] ?? []).forEach((t, token) => {
        let pt: Pt;
        let key: string;
        if (t.at === OFF) {
          pt = turned(YARD[token] as Pt, arm);
          key = `yard-${owner}-${token}`;
        } else if (t.at === HOME) {
          pt = turned(HOME_SLOTS[homeSlot++ % 4] as Pt, arm);
          key = `home-${owner}-${token}`;
        } else {
          const cell = cellAt(arm, t.at) as { r: number; c: number };
          pt = centreOf(cell);
          key = `${cell.r},${cell.c}`;
        }
        out.push({ owner, token, at: t.at, pt, key });
      });
    });
    const groups = new Map<string, number>();
    for (const p of out) groups.set(p.key, (groups.get(p.key) ?? 0) + 1);
    const seen = new Map<string, number>();
    return out.map((p) => {
      const n = groups.get(p.key) ?? 1;
      const k = seen.get(p.key) ?? 0;
      seen.set(p.key, k + 1);
      const off = (SPREAD[Math.min(n, 4) - 1] as Pt[])[k % 4] as Pt;
      return { ...p, pt: { y: p.pt.y + off.y, x: p.pt.x + off.x }, stacked: n > 1 };
    });
  }, [view]);

  // Squares the chosen die would take each movable token to.
  const targets = rolling || die === null ? [] : moves.filter((m) => m.die === die);

  const mover = onTurn ? moverOf(view, onTurn) : null;
  const status = statusLine(view, me, readOnly, nameOf, mover, moves.length > 0);

  return (
    <div className="flex w-full flex-col items-center gap-3">
      <div
        className="relative aspect-square w-full max-w-[30rem] rounded-[1.4rem] bg-gradient-to-br from-madder to-madder-dark p-[2.2%] shadow-[0_10px_30px_-12px_rgb(0_0_0/0.5)]"
        data-saripat-board
      >
        {/* Stitching just inside the cloth's edge. */}
        <div className="pointer-events-none absolute inset-[1.1%] rounded-[1.1rem] border-2 border-dashed border-ivory/25" />
        <div className="relative size-full">
          <Cloth view={view} armSeat={armSeat} />
          {/* Players' names in their corners. */}
          {view.seats.map((id, seat) => {
            const arm = view.arms[seat] as number;
            // Between the four waiting tokens, in the middle of the corner.
            const at = turned({ y: 15, x: 15 }, arm);
            const partner = partnerOf(view, id);
            return (
              <span
                key={id}
                className={`absolute z-10 max-w-[30%] -translate-x-1/2 -translate-y-1/2 truncate rounded-full px-2 py-0.5 text-center text-[clamp(0.6rem,2.6vw,0.8rem)] font-bold whitespace-nowrap transition ${
                  onTurn === id ? "bg-ivory text-ink shadow" : "text-ivory/80"
                }`}
                style={{ top: pct(at.y), left: pct(at.x) }}
              >
                <span
                  className="mr-1 inline-block size-2 rounded-full align-middle ring-1 ring-ivory/70"
                  style={{ background: hue(id) }}
                />
                {nameOf(id)}
                {partner && <span className="font-normal opacity-70"> & {nameOf(partner)}</span>}
              </span>
            );
          })}
          {targets.map((m) => {
            const cell = cellAt(view.arms[seatIndex(m.owner)] as number, m.to);
            if (!cell) return null;
            const pt = centreOf(cell);
            return (
              <span
                key={`t-${m.owner}-${m.token}`}
                aria-hidden="true"
                className="pointer-events-none absolute z-10 size-[4.2%] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-dashed"
                style={{ top: pct(pt.y), left: pct(pt.x), borderColor: hue(m.owner) }}
              />
            );
          })}
          {placed.map((p) => {
            const m = rolling ? undefined : moveFor(p.owner, p.token);
            const small = p.at === HOME;
            const size = small ? 3.1 : p.stacked ? 3.9 : 4.6;
            const where =
              p.at === OFF ? "waiting" : p.at === HOME ? "home" : `${p.at + 1} steps along`;
            const style: CSSProperties = {
              top: pct(p.pt.y),
              left: pct(p.pt.x),
              width: `${size}%`,
              height: `${size}%`,
              background: `radial-gradient(circle at 35% 30%, rgb(255 255 255 / 0.55), transparent 45%), ${hue(p.owner)}`,
            };
            return (
              <button
                type="button"
                key={`${p.owner}-${p.token}`}
                disabled={!m}
                onClick={() => m && play(m)}
                aria-label={`${nameOf(p.owner)}'s ${SEAT_NAMES[seatIndex(p.owner) % 4]} token ${p.token + 1}, ${where}`}
                data-token={`${p.owner}:${p.token}`}
                data-movable={m ? "" : undefined}
                className={`absolute z-20 -translate-x-1/2 -translate-y-1/2 rounded-full shadow-[0_2px_0_rgb(0_0_0/0.35),inset_0_-2px_0_rgb(0_0_0/0.25)] ring-1 ring-black/30 transition-[top,left,width,height] duration-500 ease-out before:absolute before:-inset-[60%] before:content-[''] ${
                  m ? "z-30 cursor-pointer ring-2 ring-ivory motion-safe:animate-token-ready" : ""
                } ${cursor === `${p.owner}:${p.token}` ? "outline-4 outline-offset-2 outline-sun" : ""}`}
                style={style}
              />
            );
          })}
        </div>
      </div>

      <div className="flex w-full max-w-[30rem] items-center justify-between gap-3 px-1">
        <div className="flex items-center gap-3">
          {([0, 1] as const).map((d) => {
            const value = shown?.[d] ?? null;
            const used = view.dice ? view.used[d] : view.phase !== "over" && !!shown;
            const pickable = free.length === 2 && !rolling;
            return (
              <button
                type="button"
                key={d}
                disabled={!pickable}
                aria-pressed={pickable ? die === d : undefined}
                aria-label={
                  value ? `Die ${d + 1}: ${value}${used ? ", used" : ""}` : `Die ${d + 1}`
                }
                onClick={() => setChosen(d)}
                className={`rounded-xl p-1 transition ${used ? "opacity-35" : ""} ${
                  pickable && die === d ? "bg-sun/70 ring-2 ring-ink" : ""
                }`}
                data-die={d}
              >
                <Die
                  value={value}
                  rollId={view.rolls}
                  rolling={rolling}
                  timing={rolling ? tumble(d, view.rolls) : undefined}
                />
              </button>
            );
          })}
        </div>
        {myTurn && view.phase === "roll" && (
          <button
            type="button"
            disabled={!canAct}
            onClick={roll}
            className="rounded-full bg-ink px-6 py-3 font-display text-lg font-black text-paper shadow-md transition active:scale-95 disabled:opacity-40"
          >
            Roll
          </button>
        )}
      </div>

      <p className="text-center font-display text-xl font-bold" aria-live="polite">
        {status}
      </p>
      <EventLog view={view} nameOf={nameOf} />
    </div>
  );
}

/** The cloth itself: the cross of squares, safe ✕s, home columns and the centre. */
function Cloth({ view, armSeat }: { view: SariView; armSeat: (arm: number) => number }) {
  const armHue = (arm: number) => {
    const seat = armSeat(arm);
    return seat < 0 ? "var(--color-ivory)" : (SEAT_HUES[seat % 4] as string);
  };
  const cells = useMemo(() => {
    const out: { r: number; c: number; kind: "loop" | "safe" | "home"; arm: number }[] = [];
    for (let i = 0; i < LOOP; i++) {
      out.push({
        ...loopCell(i),
        kind: SAFE_SQUARES.includes(i) ? "safe" : "loop",
        arm: Math.floor(i / ARM_LEN),
      });
    }
    for (const arm of [0, 1, 2, 3]) {
      for (let at = LOOP; at < HOME; at++) {
        out.push({ ...(cellAt(arm, at) as { r: number; c: number }), kind: "home", arm });
      }
    }
    return out;
  }, []);
  const [a0, a1, a2, a3] = [0, 1, 2, 3].map(armHue);
  return (
    <div className="absolute inset-0 grid grid-cols-[repeat(19,1fr)] grid-rows-[repeat(19,1fr)] gap-[0.35%]">
      {cells.map(({ r, c, kind, arm }) => (
        <div
          key={`${r},${c}`}
          className="relative flex items-center justify-center rounded-[18%] bg-ivory"
          style={{
            gridRow: r + 1,
            gridColumn: c + 1,
            background:
              kind === "home"
                ? `color-mix(in oklab, ${armHue(arm)} ${view.arms.includes(arm) ? 45 : 0}%, var(--color-ivory))`
                : undefined,
          }}
          data-safe={kind === "safe" ? "" : undefined}
        >
          {kind === "safe" && (
            <svg viewBox="0 0 10 10" className="size-[78%] text-madder" aria-hidden="true">
              <path
                d="M2 2 8 8M8 2 2 8"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinecap="round"
              />
            </svg>
          )}
        </div>
      ))}
      {/* The centre: four triangles, each pointing in to it from its arm. */}
      <div
        className="rounded-[6%] ring-2 ring-ivory"
        style={{
          gridRow: "9 / span 3",
          gridColumn: "9 / span 3",
          background: `conic-gradient(from 45deg, ${a1} 0 25%, ${a0} 0 50%, ${a3} 0 75%, ${a2} 0 100%)`,
        }}
      />
    </div>
  );
}

function statusLine(
  view: SariView,
  me: string,
  readOnly: boolean,
  nameOf: (id: string) => string,
  mover: string | null,
  canMove: boolean,
): string {
  if (view.phase === "over") {
    const won = view.winners.includes(me) && !readOnly;
    if (won) return view.winners.length > 1 ? "Your team wins! 🎉" : "You win! 🎉";
    return `${view.winners.map(nameOf).join(" & ")} ${view.winners.length > 1 ? "win" : "wins"}`;
  }
  const p = currentPlayer(view);
  const you = p === me && !readOnly;
  if (view.phase === "roll") return you ? "Your roll" : `${nameOf(p)}'s roll…`;
  const helping = mover && mover !== p ? ` ${nameOf(mover)}'s token` : " a token";
  if (you) return canMove ? `Move${helping}` : "Waiting…";
  return `${nameOf(p)} is moving…`;
}

/** The last few things that happened, newest first. */
function EventLog({ view, nameOf }: { view: SariView; nameOf: (id: string) => string }) {
  const lines = view.log
    .slice(-4)
    .reverse()
    .map((e, i) => ({ text: describe(e, nameOf), i }))
    .filter((l) => l.text);
  if (!lines.length) return null;
  return (
    <ul className="flex w-full max-w-[30rem] flex-col gap-0.5 px-2 pb-20 text-sm text-ink/70">
      {lines.map((l) => (
        <li key={`${view.log.length}-${l.i}`} className={l.i === 0 ? "font-semibold text-ink" : ""}>
          {l.text}
        </li>
      ))}
    </ul>
  );
}

function describe(e: SariEvent, nameOf: (id: string) => string): string {
  const tok = (owner: string, by: string) =>
    owner === by ? "a token" : `${nameOf(owner)}'s token`;
  switch (e.t) {
    case "roll":
      return `${nameOf(e.by)} rolled ${e.dice[0]} and ${e.dice[1]}`;
    case "enter":
      return `${nameOf(e.by)} brought ${tok(e.owner, e.by)} in`;
    case "move":
      return `${nameOf(e.by)} moved ${tok(e.owner, e.by)} ${e.steps} square${e.steps === 1 ? "" : "s"}`;
    case "capture":
      return `${nameOf(e.by)} sent ${e.victims.map((v) => `${nameOf(v.owner)}'s token`).join(" and ")} back! 💥`;
    case "lost":
      return `${nameOf(e.by)} couldn't use ${e.dice.join(" and ")}`;
    case "home":
      return `${nameOf(e.owner)}'s token reached home 🏠`;
  }
}
