// Holds an undoable move on this phone for a moment, with an Undo bar, before sending it.

import { type MouseEvent, useEffect, useRef, useState } from "react";
import { UNDO_KEYS } from "../../components/shortcuts-dialog";
import { UndoBar } from "../../components/undo-bar";
import { gameUi } from "../../games/registry";
import type { AnyGameComponent, GameProps, UndoableMove } from "../../games/types";
import { DOUBLE_TAP_MS } from "../../hooks/use-double-tap";
import { useGameKeys } from "../../hooks/use-game-keys";
import { useQuickPlay } from "../../hooks/use-quick-play";
import { undoDelayMs } from "../../storage";
import { useRoom } from "../../store/room";

type Pending = { id: number; action: unknown; label: string; ms: number; at: number };
let pendingId = 0;

/**
 * The game board, with moves held back for a moment so they can be undone. The server
 * decides everything, so "undo" can't take a move back once it's sent: instead an undoable
 * move (see GameUi `undoLabel`) waits here with an Undo bar, and only goes out when the bar runs
 * out or is dismissed. Leaving the page sends a waiting move rather than losing it.
 */
export function UndoableGame({
  gameId,
  Game,
  send,
  canAct,
  ...props
}: Omit<GameProps, "canAct" | "sendAction" | "quickPlay"> & {
  gameId: string;
  Game: AnyGameComponent;
  canAct: boolean;
  send(action: unknown): void;
}) {
  const [pending, setPending] = useState<Pending | null>(null);
  const roomSend = useRoom((s) => s.send);
  const quickPlay = useQuickPlay() && !props.readOnly;
  // Refs so the timer and the unmount cleanup always see the latest move and socket.
  const latest = useRef({ pending, send });
  latest.current = { pending, send };
  const flush = useRef(() => {
    const p = latest.current.pending;
    if (!p) return;
    latest.current.pending = null;
    setPending(null);
    latest.current.send(p.action);
  }).current;

  useEffect(() => {
    if (!pending) return;
    const t = setTimeout(flush, pending.ms);
    return () => clearTimeout(t);
  }, [pending, flush]);
  // Unmounting (leaving the room, the game ending) sends a move that was still waiting.
  useEffect(() => flush, [flush]);

  const sendAction = (action: unknown, opts?: { forced?: boolean }) => {
    const label = gameUi(gameId)?.undoLabel?.(action as UndoableMove);
    const ms = undoDelayMs();
    // Nothing to undo when it was the only move there was.
    if (!label || ms === 0 || opts?.forced) return send(action);
    const next = { id: ++pendingId, action, label, ms, at: performance.now() };
    // Update the ref now, not on the next render, so a very quick third tap sees it.
    latest.current.pending = next;
    setPending(next);
  };

  // Triple tap: a double tap just queued this move; one more quick tap sends it now. That
  // tap's own click is swallowed: until the server replies, the board still looks as it
  // did, so the click would otherwise queue (or select) the same move all over again.
  const swallowClick = useRef(false);
  const onPointerDownCapture = () => {
    swallowClick.current = false; // a leftover from a tap that never clicked
    const p = latest.current.pending;
    if (p && performance.now() - p.at <= DOUBLE_TAP_MS) {
      swallowClick.current = true;
      flush();
    }
  };
  const onClickCapture = (e: MouseEvent) => {
    if (!swallowClick.current) return;
    swallowClick.current = false;
    e.stopPropagation();
    e.preventDefault();
  };

  // Space: send a waiting move now, and (if playing alone) wake the computers up.
  // U or Esc: take a waiting move back.
  useGameKeys(
    UNDO_KEYS,
    {
      now: () => {
        flush();
        roomSend({ type: "hurry" });
      },
      undo: () => setPending(null),
    },
    true,
  );

  return (
    <>
      {/* Capture phase: sees the third tap even though the game ignores taps while a
          move waits (canAct is false then). */}
      <div
        className="contents"
        onPointerDownCapture={onPointerDownCapture}
        onClickCapture={onClickCapture}
      >
        <Game
          {...props}
          canAct={canAct && !pending}
          sendAction={sendAction}
          quickPlay={quickPlay}
        />
      </div>
      {pending && (
        <UndoBar
          id={pending.id}
          label={pending.label}
          ms={pending.ms}
          onUndo={() => setPending(null)}
          onSendNow={flush}
        />
      )}
    </>
  );
}
