import type { CSSProperties } from "react";

/**
 * The "you can still take that back" bar. A move sits on this phone for `ms` while the
 * bar's timer strip runs down and the bar fades; then it's sent (see UndoableGame in
 * routes/room/undoable-game.tsx). Undo drops the move; ✕ sends it right away.
 */
export function UndoBar({
  id,
  label,
  ms,
  onUndo,
  onSendNow,
}: {
  /** Changes per move, so a new move restarts the animations. */
  id: number;
  label: string;
  ms: number;
  onUndo(): void;
  onSendNow(): void;
}) {
  const timed = { animationDuration: `${ms}ms` } as CSSProperties;
  return (
    <div
      key={id}
      role="status"
      className="pointer-events-none fixed inset-x-0 bottom-[calc(6.5rem+env(safe-area-inset-bottom))] z-30 mx-auto flex max-w-md justify-center px-4 motion-safe:animate-undo-in"
      data-undo-bar=""
    >
      <div
        className="pointer-events-auto relative flex w-full items-center gap-2 overflow-hidden rounded-2xl bg-ink py-2 pr-2 pl-4 text-paper shadow-xl motion-safe:animate-undo-out"
        style={timed}
      >
        <span className="min-w-0 flex-1 truncate font-display font-bold">{label}</span>
        <button
          type="button"
          onClick={onUndo}
          className="rounded-xl bg-sun px-4 py-2 font-display font-black text-night active:scale-95"
        >
          ↶ Undo
        </button>
        <button
          type="button"
          onClick={onSendNow}
          aria-label="Dismiss and send now"
          title="Send now"
          className="flex size-9 items-center justify-center rounded-xl text-lg text-paper/70 active:scale-95"
        >
          ✕
        </button>
        <span
          aria-hidden="true"
          className="absolute inset-x-0 bottom-0 h-1 origin-left bg-sun motion-safe:animate-undo-drain"
          style={timed}
        />
      </div>
    </div>
  );
}
