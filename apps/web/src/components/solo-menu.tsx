import { getGame } from "@fg/games";
import type { StateMessage } from "@fg/protocol";
import { useEffect, useRef, useState } from "react";
import { saveBotLevel } from "../storage";
import { useRoom } from "../store/room";
import { BotLevelControl, levelLabel } from "./bot-level";

/** Playing alone against computers: `me` is the only person seated and online. */
function isSolo(state: StateMessage, me: string): boolean {
  const humans = state.room.players.filter((p) => p.connected && !p.bot);
  return humans.length === 1 && humans[0]?.id === me;
}

/**
 * Header 🤖 button, only while playing alone against computers. Opens a sheet to
 * change the computers' level mid-game and to deal the round again (or restart a game
 * that has no rounds). The server checks "solo" too; this only decides what to show.
 */
export function SoloMenu({ state, me }: { state: StateMessage; me: string }) {
  const [open, setOpen] = useState(false);
  if (state.room.status !== "playing" || !isSolo(state, me)) return null;
  const level = levelLabel[state.room.botLevel];
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title={`Solo options (computers on ${level})`}
        aria-label={`Solo options: computers on ${level}`}
        className="relative flex size-9 items-center justify-center rounded-full bg-white text-lg ring-2 ring-ink/10"
      >
        🤖{/* The level's initial, so it's visible without opening the sheet. */}
        <span className="-right-1 -bottom-1 absolute flex size-4 items-center justify-center rounded-full bg-ink text-[0.6rem] font-black text-paper">
          {level[0]}
        </span>
      </button>
      {open && <SoloSheet state={state} onClose={() => setOpen(false)} />}
    </>
  );
}

function SoloSheet({ state, onClose }: { state: StateMessage; onClose(): void }) {
  const send = useRoom((s) => s.send);
  const conn = useRoom((s) => s.conn);
  const ref = useRef<HTMLDialogElement>(null);
  // First tap on restart arms it; the second (the confirm button) sends it.
  const [confirming, setConfirming] = useState(false);
  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);
  const hasRounds = !!getGame(state.gameId ?? "")?.restartRound;
  const what = hasRounds ? "round" : "game";
  const offline = conn !== "open";

  return (
    // Native <dialog>, as in PlaySheet: backdrop, focus trap and Esc for free.
    <dialog
      ref={ref}
      aria-label="Solo options"
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={() => {}}
      className="mx-auto mt-auto mb-0 w-full max-w-sm bg-transparent p-0 text-ink backdrop:bg-ink/45 motion-safe:animate-sheet-up"
    >
      <div className="flex flex-col gap-5 rounded-t-[2rem] bg-paper p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl font-black">Playing solo</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex size-9 items-center justify-center rounded-full bg-ink/10 text-lg font-bold"
          >
            ✕
          </button>
        </div>
        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold text-ink/70">🤖 How well the computers play</h3>
          <BotLevelControl
            level={state.room.botLevel}
            disabled={offline}
            onPick={(level) => {
              send({ type: "setBotLevel", level });
              saveBotLevel(level);
            }}
          />
        </section>
        <section className="flex flex-col gap-2">
          {confirming ? (
            <>
              <p className="text-sm text-ink/70">
                Deal again? This {what}'s progress is lost
                {hasRounds ? "; earlier rounds' scores stay." : "."}
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setConfirming(false)}
                  className="flex-1 rounded-2xl px-3 py-2 font-semibold ring-2 ring-ink/15"
                >
                  Keep playing
                </button>
                <button
                  type="button"
                  disabled={offline}
                  onClick={() => {
                    send({ type: "restartRound" });
                    onClose();
                  }}
                  className="flex-1 rounded-2xl bg-ink px-3 py-2 font-semibold text-paper disabled:opacity-50"
                >
                  Yes, restart
                </button>
              </div>
            </>
          ) : (
            <button
              type="button"
              disabled={offline}
              onClick={() => setConfirming(true)}
              className="rounded-2xl px-3 py-2 font-semibold ring-2 ring-ink/15 disabled:opacity-50"
            >
              🔄 Restart {what}
            </button>
          )}
        </section>
      </div>
    </dialog>
  );
}
