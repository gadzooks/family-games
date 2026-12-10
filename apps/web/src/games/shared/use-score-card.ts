import { useEffect, useRef, useState } from "react";

/**
 * Whether a game's score card pop-up is open. It opens by itself whenever `ended` changes:
 * which round or hand last ended, -1 once the game is over, 0 before any has. Once per
 * change, and not on a reload (the first value seen counts as already shown). It waits
 * while `wait` is true (e.g. the last trick still on the felt); a change seen while `show`
 * is false (the player has already moved on) is skipped.
 */
export function useScoreCard(
  ended: number,
  { wait = false, show = true }: { wait?: boolean; show?: boolean } = {},
): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(false);
  const seen = useRef(ended);
  useEffect(() => {
    if (wait || ended === seen.current) return;
    seen.current = ended;
    // A rematch starts with nothing finished: nothing to show yet.
    if (ended !== 0 && show) setOpen(true);
  }, [ended, wait, show]);
  return [open, setOpen];
}
