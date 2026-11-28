import { COLORS, type Color, type Dice } from "@fg/game-qwixx";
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

export function Die({ value, color }: { value: number; color?: Color }) {
  const face = color ? `${ROW[color].bg} text-white` : "bg-white text-ink ring-2 ring-ink/15";
  return (
    <div
      className={`grid size-11 grid-cols-3 grid-rows-3 place-items-center rounded-xl p-1.5 shadow-sm ${face}`}
      role="img"
      aria-label={`${color ?? "white"} ${value}`}
    >
      {Array.from({ length: 9 }, (_, i) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: fixed pip slots.
          key={i}
          className={`size-1.5 rounded-full ${PIPS[value]?.includes(i) ? "bg-current" : ""}`}
        />
      ))}
    </div>
  );
}

export function DiceRow({ dice, lockedRows }: { dice: Dice | null; lockedRows: Color[] }) {
  if (!dice) {
    return <p className="text-center text-sm text-ink/50">No dice rolled yet</p>;
  }
  return (
    <div className="flex items-center justify-center gap-2">
      <Die value={dice.w1} />
      <Die value={dice.w2} />
      <span className="mx-1 h-8 w-px bg-ink/15" />
      {COLORS.map((c) => {
        const v = dice[c];
        if (v === undefined || lockedRows.includes(c)) {
          return (
            <div
              key={c}
              className={`size-11 rounded-xl opacity-20 ${ROW[c].soft}`}
              title={`${c} locked`}
            />
          );
        }
        return <Die key={c} value={v} color={c} />;
      })}
    </div>
  );
}
