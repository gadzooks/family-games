import { useEffect, useState } from "react";

/**
 * Whether the browser thinks it has a network (`navigator.onLine`), kept current by the
 * `online` and `offline` events. "Online" can still mean the server is unreachable, so
 * callers that need the server still handle a failed request.
 */
export function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  return online;
}
