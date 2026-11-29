import { COLORS, type Color, type Dice, type Phase } from "@fg/game-qwixx";
import { useEffect, useRef, useState } from "react";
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

/** How long the tumble lasts before the dice settle on the server's roll. */
export const ROLL_ANIMATION_MS = 650;

export function Die({
  value,
  color,
  rolling = false,
}: {
  /** null = blank face (no roll yet). */
  value: number | null;
  color?: Color;
  rolling?: boolean;
}) {
  const face = color ? `${ROW[color].bg} text-white` : "bg-white text-ink ring-2 ring-ink/15";
  return (
    <div
      className={`grid size-11 grid-cols-3 grid-rows-3 place-items-center rounded-xl p-1.5 shadow-sm ${face} ${
        rolling ? "animate-dice-tumble" : ""
      }`}
      role="img"
      aria-label={value === null ? `${color ?? "white"} die` : `${color ?? "white"} ${value}`}
    >
      {Array.from({ length: 9 }, (_, i) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: fixed pip slots.
          key={i}
          className={`size-1.5 rounded-full ${value && PIPS[value]?.includes(i) ? "bg-current" : ""}`}
        />
      ))}
    </div>
  );
}

/**
 * True for a moment right after a new roll arrives (phase goes roll → white).
 * Purely cosmetic: the real numbers always come from the server.
 */
function useRollAnimation(phase: Phase): boolean {
  const prev = useRef(phase);
  const [rolling, setRolling] = useState(false);
  useEffect(() => {
    const justRolled = prev.current === "roll" && phase === "white";
    prev.current = phase;
    if (!justRolled || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setRolling(true);
    const t = setTimeout(() => setRolling(false), ROLL_ANIMATION_MS);
    return () => clearTimeout(t);
  }, [phase]);
  return rolling;
}

/** While tumbling, flick through random faces (UI-only randomness, never game state). */
function useFlicker(active: boolean): () => number {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setTick((n) => n + 1), 90);
    return () => clearInterval(t);
  }, [active]);
  return () => 1 + Math.floor(Math.random() * 6);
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
  const rolling = useRollAnimation(phase);
  const randomFace = useFlicker(rolling);
  // Before a roll, last turn's dice are stale: show them faded so nobody plays off them.
  const stale = phase === "roll" || !dice;
  const show = (v: number | undefined) => (rolling ? randomFace() : (v ?? null));

  return (
    <div
      className={`flex items-center justify-center gap-2 transition ${
        stale ? "scale-90 opacity-30 grayscale" : ""
      }`}
      data-dice={stale ? "stale" : rolling ? "rolling" : "rolled"}
      title={stale ? "Waiting for the next roll" : undefined}
    >
      <Die value={show(dice?.w1)} rolling={rolling} />
      <Die value={show(dice?.w2)} rolling={rolling} />
      <span className="mx-1 h-8 w-px bg-ink/15" />
      {COLORS.map((c) => {
        if (lockedRows.includes(c) || (dice && dice[c] === undefined)) {
          return (
            <div
              key={c}
              className={`size-11 rounded-xl opacity-20 ${ROW[c].soft}`}
              title={`${c} locked`}
            />
          );
        }
        return <Die key={c} value={show(dice?.[c])} color={c} rolling={rolling} />;
      })}
    </div>
  );
}
