import { useRoom } from "../store/room";

/** Visible whenever the socket isn't open (after the first connect). */
export function ConnectionBanner() {
  const conn = useRoom((s) => s.conn);
  const joined = useRoom((s) => s.me !== null);
  if (conn === "open" || !joined) return null;
  return (
    <div
      role="status"
      className="sticky top-0 z-30 -mx-4 bg-sun px-4 py-2 text-center text-sm font-semibold text-night"
    >
      Connection lost — reconnecting…
    </div>
  );
}
