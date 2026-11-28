import { useEffect, useRef } from "react";

const BASE_TITLE = "Family Games";

/**
 * When it becomes my turn: vibrate (Android; iOS Safari ignores it) and, if the tab is
 * in the background, flash the tab title until the player comes back.
 */
export function useTurnCue(myTurn: boolean): void {
  const was = useRef(myTurn);

  useEffect(() => {
    const becameMyTurn = myTurn && !was.current;
    was.current = myTurn;
    if (becameMyTurn) navigator.vibrate?.([120, 60, 120]);
    if (!myTurn || !document.hidden) {
      document.title = BASE_TITLE;
      return;
    }

    let on = false;
    const timer = setInterval(() => {
      on = !on;
      document.title = on ? "🎲 Your turn!" : BASE_TITLE;
    }, 1000);
    const stop = () => {
      if (!document.hidden) {
        clearInterval(timer);
        document.title = BASE_TITLE;
      }
    };
    document.addEventListener("visibilitychange", stop);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", stop);
      document.title = BASE_TITLE;
    };
  }, [myTurn]);
}
