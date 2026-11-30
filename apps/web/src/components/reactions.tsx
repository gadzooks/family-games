import { type PublicPlayer, REACTIONS } from "@fg/protocol";
import { useState } from "react";
import { useRoom } from "../store/room";

/** Floating emoji button (opposite the chat button) and the emoji everyone has sent. */
export function Reactions({ players, me }: { players: PublicPlayer[]; me: string }) {
  const reactions = useRoom((s) => s.reactions);
  const chatOpen = useRoom((s) => s.chatOpen);
  const conn = useRoom((s) => s.conn);
  const send = useRoom((s) => s.send);
  const [open, setOpen] = useState(false);
  const nameOf = (id: string) =>
    id === me ? "You" : (players.find((p) => p.id === id)?.name ?? "Someone");

  return (
    <>
      <div className="pointer-events-none fixed inset-0 z-30 overflow-hidden" aria-live="polite">
        {reactions.map((r) => (
          <div
            key={r.id}
            data-reaction={r.emoji}
            className="absolute bottom-24 flex animate-float-up flex-col items-center"
            // Spread them out so a burst doesn't pile up in one column.
            style={{ left: `${8 + ((r.id * 37) % 72)}%` }}
          >
            <span className="text-5xl">{r.emoji}</span>
            <span className="rounded-full bg-ink/80 px-2 text-xs font-bold text-paper">
              {nameOf(r.from)}
            </span>
          </div>
        ))}
      </div>
      {!chatOpen && (
        <div className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-4 z-20 flex flex-col-reverse items-start gap-2">
          <button
            type="button"
            onClick={() => setOpen(!open)}
            aria-expanded={open}
            aria-label="Reactions"
            className="flex size-14 items-center justify-center rounded-full bg-white text-2xl shadow-lg ring-2 ring-ink/10"
          >
            {open ? "✕" : "🎉"}
          </button>
          {open && (
            <div className="flex gap-1 rounded-full bg-white p-1 shadow-lg ring-2 ring-ink/10">
              {REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  disabled={conn !== "open"}
                  onClick={() => {
                    send({ type: "react", emoji });
                    setOpen(false);
                  }}
                  aria-label={`React ${emoji}`}
                  className="size-11 rounded-full text-2xl active:scale-90 disabled:opacity-40"
                >
                  {emoji}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );
}
