import { useEffect, useState } from "react";

export const prefersReducedMotion = () =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Steps through a demo's frames (each shown for its own number of ms), then starts over.
 * Returns the current frame and how many times it has looped (starting at 1, so a die can
 * use it as its roll counter). With reduced motion, it just shows the last frame.
 */
export function useFrames(durations: readonly number[]): { frame: number; loop: number } {
  const [still] = useState(prefersReducedMotion);
  const [at, setAt] = useState({ frame: 0, loop: 1 });
  useEffect(() => {
    if (still) return;
    const id = setTimeout(
      () =>
        setAt(({ frame, loop }) =>
          frame + 1 < durations.length ? { frame: frame + 1, loop } : { frame: 0, loop: loop + 1 },
        ),
      durations[at.frame],
    );
    return () => clearTimeout(id);
  }, [at, durations, still]);
  return still ? { frame: durations.length - 1, loop: 0 } : at;
}
