import {
  COLORS,
  type Color,
  cellIndex,
  MARKS_TO_LOCK,
  MAX_PENALTIES,
  PENALTY_POINTS,
  type QwixxAction,
  ROW_NUMBERS,
  type Sheet,
} from "@fg/game-qwixx";
import { ROW } from "./styles";

export interface SheetProps {
  sheet: Sheet;
  lockedRows: Color[];
  /** Legal action per "color:number" cell, if tapping it does something now. */
  legal?: Map<string, QwixxAction>;
  /** The cell chosen but not yet confirmed ("color:number"), drawn with a dashed cross. */
  selected?: string | null;
  /** Tap on a legal cell (selects it; the board confirms before sending). */
  onMark?(key: string): void;
  /** Called when a cell that isn't playable right now is tapped (to explain why). */
  onBlockedTap?(color: Color, n: number): void;
  compact?: boolean;
}

export const cellKey = (color: Color, n: number) => `${color}:${n}`;

/** One player's score sheet. Interactive when `legal` + `onMark` are given. */
export function ScoreSheet({
  sheet,
  lockedRows,
  legal,
  selected = null,
  onMark,
  onBlockedTap,
  compact = false,
}: SheetProps) {
  const size = compact ? "h-6 text-[10px] rounded" : "h-10 text-sm rounded-md";
  return (
    <div
      className={`flex flex-col ${compact ? "gap-0.5" : "gap-1.5"}`}
      data-sheet={compact ? "other" : "mine"}
    >
      {COLORS.map((color) => {
        const marked = sheet.rows[color];
        const lastIdx = Math.max(-1, ...marked.map((n) => cellIndex(color, n)));
        const rowClosed = lockedRows.includes(color);
        return (
          <div
            key={color}
            className={`keep-light grid grid-cols-12 gap-0.5 p-0.5 ${compact ? "rounded-md" : "rounded-lg"} ${ROW[color].bg} ${
              rowClosed && !sheet.locks[color] ? "opacity-45" : ""
            }`}
          >
            {ROW_NUMBERS[color].map((n, i) => {
              const isMarked = marked.includes(n);
              const key = cellKey(color, n);
              const action = legal?.get(key);
              const isSelected = selected === key;
              const dead = !isMarked && (i < lastIdx || rowClosed);
              const playable = !!action && !!onMark;
              return (
                <button
                  key={n}
                  type="button"
                  // Non-playable cells stay tappable when there's a hint to show.
                  disabled={!playable && !onBlockedTap}
                  aria-disabled={!playable}
                  onClick={() => (action && onMark ? onMark(key) : onBlockedTap?.(color, n))}
                  aria-pressed={action && onMark ? isSelected : undefined}
                  aria-label={`${color} ${n}${isMarked ? ", crossed" : ""}${action ? ", available" : ""}`}
                  className={`relative flex items-center justify-center font-bold tabular-nums transition ${size} ${
                    action
                      ? `z-10 scale-110 text-ink shadow-md ring-2 ring-ink ${isSelected ? "bg-sun" : "bg-white"}`
                      : `bg-white/90 ${ROW[color].text}`
                  } ${dead ? "opacity-35" : ""}`}
                >
                  {n}
                  {isMarked && <Cross compact={compact} />}
                  {isSelected && <Cross compact={compact} pending />}
                </button>
              );
            })}
            <div
              className={`flex items-center justify-center ${size} ${
                sheet.locks[color] ? "bg-night text-white" : "bg-white/40 text-white"
              }`}
              title={
                sheet.locks[color]
                  ? "Locked by this player"
                  : rowClosed
                    ? "Row closed"
                    : `Cross off ${MARKS_TO_LOCK} in this row, then its last number, to lock it`
              }
              data-locked={sheet.locks[color] ? color : undefined}
            >
              <span className="flex flex-col items-center leading-none">
                <LockIcon compact={compact} />
                {/* Progress toward the 5 marks needed before this row can be locked. */}
                {!compact && !sheet.locks[color] && !rowClosed && marked.length > 0 && (
                  <span className="mt-0.5 text-[9px] font-bold tabular-nums">
                    {Math.min(marked.length, MARKS_TO_LOCK)}/{MARKS_TO_LOCK}
                  </span>
                )}
              </span>
            </div>
          </div>
        );
      })}
      <Penalties count={sheet.penalties} compact={compact} />
    </div>
  );
}

function Penalties({ count, compact }: { count: number; compact: boolean }) {
  return (
    <div
      className={`flex items-center gap-1 ${compact ? "text-[10px]" : "text-xs"} font-semibold text-ink/60`}
    >
      <span className="mr-1 uppercase tracking-wide">Penalties</span>
      {Array.from({ length: MAX_PENALTIES }, (_, i) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: fixed slots.
          key={i}
          data-penalty={i < count ? "" : undefined}
          className={`relative flex items-center justify-center rounded ring-2 ring-ink/20 ${
            compact ? "size-4" : "size-6"
          }`}
        >
          {i < count && <Cross compact />}
        </span>
      ))}
      {count > 0 && <span className="ml-1">−{count * PENALTY_POINTS}</span>}
    </div>
  );
}

export function Cross({ compact, pending = false }: { compact: boolean; pending?: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={`absolute inset-0 m-auto size-full p-0.5 ${pending ? "text-ink/50" : "text-ink"}`}
      aria-hidden="true"
    >
      <path
        d="M5 5l14 14M19 5L5 19"
        stroke="currentColor"
        strokeWidth={compact ? 3 : 3.5}
        strokeLinecap="round"
        // pathLength=1 lets the dash animation "draw" the cross regardless of size.
        pathLength={pending ? undefined : 1}
        strokeDasharray={pending ? "3 3" : 1}
        className={pending ? undefined : "motion-safe:animate-cross-draw"}
      />
    </svg>
  );
}

export function LockIcon({ compact }: { compact: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className={compact ? "size-3" : "size-4"} aria-hidden="true">
      <rect x="5" y="11" width="14" height="10" rx="2" fill="currentColor" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" strokeWidth="2.5" />
    </svg>
  );
}
