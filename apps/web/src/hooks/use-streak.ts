import type { StateMessage } from "@fg/protocol";
import { useCallback, useEffect, useRef, useState } from "react";
import { savedStreak, saveStreak } from "../storage";
import { afterGame, type Streak } from "../streak";

/** What to celebrate (or commiserate) once a game this phone's player was in ends. */
export type StreakEvent =
  | { kind: "win"; streak: Streak }
  /** A run of three or more ended: `was` wins long. */
  | { kind: "ended"; was: number; best: number };

/**
 * Counts this phone's win streak as games end, and says when there's something to show.
 * A game counts when it's seen to end (playing → over, with `me` seated), so a reload on a
 * finished game doesn't count it twice. Spectators' games don't count.
 */
export function useStreak(
  state: StateMessage | null,
  me: string | null,
): [StreakEvent | null, () => void] {
  const prev = useRef<StateMessage | null>(null);
  const [event, setEvent] = useState<StreakEvent | null>(null);
  useEffect(() => {
    const before = prev.current;
    prev.current = state;
    if (!state || !me || !before || before.room.status !== "playing") return;
    if (!state.result?.over || before.result?.over || state.gameId !== before.gameId) return;
    if (!state.gamePlayers?.includes(me)) return;
    const was = savedStreak();
    const now = afterGame(was, state.result.winners?.includes(me) ?? false);
    saveStreak(now);
    if (now.count >= 2) setEvent({ kind: "win", streak: now });
    else if (now.count === 0 && was.count >= 3) {
      setEvent({ kind: "ended", was: was.count, best: now.best });
    }
  }, [state, me]);
  // Stable, so the celebration's timers aren't restarted by every new snapshot.
  const clear = useCallback(() => setEvent(null), []);
  return [event, clear];
}
