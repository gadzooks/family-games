// The 10×10 board: spaces, chips, lines of five and the reminders over it.

import {
  BOARD,
  type C5View,
  type Card,
  CELLS,
  isCorner,
  lockedCells,
  SIZE,
} from "@fg/game-connect-five";
import type { ReactNode } from "react";
import { isRed, rankLabel, SUIT_GLYPH, suitOf } from "../shared/cards";
import { lastSpace, spaceName, TEAM_COLOURS, TEAM_HUES } from "./logic";
import { PokerChip } from "./poker-chip";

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
export function Board({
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
      className="@container relative mx-auto flex flex-col keep-light bg-white px-[2%] py-[5.5%] shadow-[0_8px_24px_-10px_rgb(0_0_0/0.45)]"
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
