import { COLORS, type Color, colorSum, type Dice, type Phase, whiteSum } from "@fg/game-qwixx";
import { type CSSProperties, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { ROW } from "./styles";

// Pip positions on a 3×3 grid (0..8, row-major) for each face.
const PIPS: Record<number, number[]> = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

// A die is a CSS 3D cube: six faces, each pushed out from the center by half the
// die's size (translateZ) and turned to face its own direction. Opposite faces add
// up to 7, like a real die.
const FACE_PLACEMENT: Record<number, string> = {
  1: "rotateY(0deg)",
  6: "rotateY(180deg)",
  2: "rotateY(90deg)",
  5: "rotateY(-90deg)",
  3: "rotateX(90deg)",
  4: "rotateX(-90deg)",
};

// How to turn the whole cube so face `n` points at the viewer (undoes FACE_PLACEMENT).
const SHOW_FACE: Record<number, { x: number; y: number }> = {
  1: { x: 0, y: 0 },
  6: { x: 0, y: 180 },
  2: { x: 0, y: -90 },
  5: { x: 0, y: 90 },
  3: { x: -90, y: 0 },
  4: { x: 90, y: 0 },
};

/** A slight 3/4 view for a die that hasn't been rolled yet, so it reads as a cube. */
const RESTING = { x: -16, y: 22 };

/** Spin time per die; dice start a little staggered (see DiceRow). */
const SPIN_MS = 1000;
const STAGGER_MS = 60;
/** How long until the last die has landed on the server's roll. */
export const ROLL_ANIMATION_MS = SPIN_MS + STAGGER_MS * 5;

/**
 * Extra whole turns to add for roll number `rollId`. Whole turns (multiples of 360°)
 * don't change which face ends up in front, they just make the cube tumble on the way.
 * Always growing with rollId, so each roll spins forward from where the last one ended.
 * UI-only randomness: the face shown always comes from the server.
 */
function spinFor(rollId: number): { x: number; y: number; z: number } {
  if (rollId === 0) return { x: 0, y: 0, z: 0 };
  const extra = () => (Math.random() < 0.5 ? 360 : 0);
  return { x: rollId * 720 + extra(), y: rollId * 360 + extra(), z: Math.random() * 12 - 6 };
}

function Face({ n, value, look }: { n: number; value: number | null; look: string }) {
  const pips = value === null ? [] : (PIPS[n] ?? []);
  return (
    <div
      className={`die-face grid grid-cols-3 grid-rows-3 place-items-center p-1.5 ${look}`}
      style={{ transform: `${FACE_PLACEMENT[n]} translateZ(var(--die-half))` }}
    >
      {Array.from({ length: 9 }, (_, i) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: fixed pip slots.
          key={i}
          className={`size-1.5 rounded-full ${pips.includes(i) ? "bg-current" : ""}`}
        />
      ))}
    </div>
  );
}

export function Die({
  value,
  color,
  rollId = 0,
  rolling = false,
  delayMs = 0,
}: {
  /** null = blank faces (no roll yet). */
  value: number | null;
  color?: Color;
  /** Bumps once per roll; drives the tumble. */
  rollId?: number;
  rolling?: boolean;
  delayMs?: number;
}) {
  const spin = useMemo(() => spinFor(rollId), [rollId]);
  const look = color ? `${ROW[color].bg} text-white` : "bg-white text-ink";
  const base = value === null ? RESTING : (SHOW_FACE[value] ?? RESTING);
  const cube: CSSProperties = {
    transform: `rotateX(${base.x + spin.x}deg) rotateY(${base.y + spin.y}deg)`,
    transitionDuration: `${SPIN_MS}ms`,
    transitionDelay: `${delayMs}ms`,
  };
  return (
    <div
      className={`die size-11 ${rolling ? "animate-dice-hop" : ""}`}
      style={{ rotate: `${spin.z}deg`, animationDelay: `${delayMs}ms` }}
      role="img"
      aria-label={value === null ? `${color ?? "white"} die` : `${color ?? "white"} ${value}`}
    >
      <div className="die-cube" style={cube} aria-hidden="true">
        {[1, 2, 3, 4, 5, 6].map((n) => (
          <Face key={n} n={n} value={value} look={look} />
        ))}
      </div>
    </div>
  );
}

/**
 * Detects a fresh roll (phase goes roll → white). Returns a counter that bumps once per
 * roll (the dice spin when it changes) and `rolling`, true until they've landed.
 * Purely cosmetic: the real numbers always come from the server.
 */
function useRollAnimation(phase: Phase): { rollId: number; rolling: boolean } {
  const prev = useRef(phase);
  const [rollId, setRollId] = useState(0);
  const [rolling, setRolling] = useState(false);
  useEffect(() => {
    const justRolled = prev.current === "roll" && phase === "white";
    prev.current = phase;
    if (!justRolled || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setRollId((n) => n + 1);
    setRolling(true);
    const t = setTimeout(() => setRolling(false), ROLL_ANIMATION_MS);
    return () => clearTimeout(t);
  }, [phase]);
  return { rollId, rolling };
}

/** Small caption under a die (fixed height so dice don't jump when it appears). */
function Caption({ children }: { children?: ReactNode }) {
  return (
    <span className="h-4 text-center font-display text-xs font-bold tabular-nums text-ink/60">
      {children}
    </span>
  );
}

export function DiceRow({
  dice,
  lockedRows,
  phase,
}: {
  dice: Dice | null;
  lockedRows: Color[];
  phase: Phase;
}) {
  const { rollId, rolling } = useRollAnimation(phase);
  // Before a roll, last turn's dice are stale: show them faded so nobody plays off them.
  const stale = phase === "roll" || !dice;
  // Spell out what the dice mean, once they've landed: the white total in the white
  // phase, and each color's two possible totals (white + color) in the color phase.
  const landed = !stale && !rolling;
  const colorOptions = (c: Color) => {
    if (!dice) return "";
    const sums = new Set([colorSum(dice, c, 0), colorSum(dice, c, 1)]);
    return [...sums].sort((a, b) => (a ?? 0) - (b ?? 0)).join(" / ");
  };

  return (
    <div
      className={`flex items-start justify-center gap-2 transition ${
        stale ? "scale-90 opacity-30 grayscale" : ""
      }`}
      data-dice={stale ? "stale" : rolling ? "rolling" : "rolled"}
      title={stale ? "Waiting for the next roll" : undefined}
    >
      <div className="flex flex-col items-center gap-1">
        <div className="flex gap-2">
          <Die value={dice?.w1 ?? null} rollId={rollId} rolling={rolling} />
          <Die value={dice?.w2 ?? null} rollId={rollId} rolling={rolling} delayMs={STAGGER_MS} />
        </div>
        <Caption>{landed && dice && phase === "white" ? `= ${whiteSum(dice)}` : null}</Caption>
      </div>
      <span className="mx-1 mt-1.5 h-8 w-px bg-ink/15" />
      {COLORS.map((c, i) => {
        if (lockedRows.includes(c) || (dice && dice[c] === undefined)) {
          return (
            <div key={c} className="flex flex-col items-center gap-1">
              <div
                className={`size-11 rounded-xl opacity-20 ${ROW[c].soft}`}
                title={`${c} locked`}
              />
              <Caption />
            </div>
          );
        }
        return (
          <div key={c} className="flex flex-col items-center gap-1">
            <Die
              value={dice?.[c] ?? null}
              color={c}
              rollId={rollId}
              rolling={rolling}
              delayMs={STAGGER_MS * (i + 2)}
            />
            <Caption>{landed && phase === "color" ? colorOptions(c) : null}</Caption>
          </div>
        );
      })}
    </div>
  );
}
