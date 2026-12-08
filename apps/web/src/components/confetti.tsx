import { type CSSProperties, useState } from "react";

/** A one-off burst of falling confetti over the whole screen. `colors` are bg-* classes. */
export function Confetti({ colors }: { colors: readonly string[] }) {
  // UI-only randomness, fixed for the life of this burst.
  const [pieces] = useState(() =>
    Array.from({ length: 70 }, (_, id) => ({
      id,
      look: colors[id % colors.length] as string,
      style: {
        left: `${Math.random() * 100}%`,
        animationDelay: `${Math.random() * 600}ms`,
        animationDuration: `${1600 + Math.random() * 1200}ms`,
        "--drift": `${Math.random() * 160 - 80}px`,
      } as CSSProperties,
    })),
  );
  return (
    <div
      className="pointer-events-none fixed inset-0 z-30 overflow-hidden motion-reduce:hidden"
      aria-hidden="true"
      data-confetti=""
    >
      {pieces.map((p) => (
        <span
          key={p.id}
          className={`absolute -top-4 h-3 w-2 animate-confetti rounded-sm ${p.look}`}
          style={p.style}
        />
      ))}
    </div>
  );
}
