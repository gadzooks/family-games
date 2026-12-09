import { useEffect, useRef } from "react";

/** How long Quick play waits before acting for you, so you can see it's your turn. */
export const AUTO_MS = 700;

/**
 * Quick play: when `action` isn't null, send it after a short pause, once per `key`. The
 * key names the moment (say, the phase and the roll count), so the same move is never sent
 * twice while waiting for the server to answer. A change of key or unmount cancels it.
 */
export function useAutoAction<A>(
  key: string,
  action: A | null,
  send: (action: A) => void,
  delayMs = AUTO_MS,
): void {
  const sentFor = useRef<string | null>(null);
  // Refs, so a re-render with a new `send` function doesn't restart the pause.
  const latest = useRef({ action, send });
  latest.current = { action, send };
  const armed = action !== null;
  useEffect(() => {
    if (!armed || sentFor.current === key) return;
    const t = setTimeout(() => {
      const { action, send } = latest.current;
      if (action === null) return;
      sentFor.current = key;
      send(action);
    }, delayMs);
    return () => clearTimeout(t);
  }, [key, armed, delayMs]);
}
