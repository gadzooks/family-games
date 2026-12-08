import { useEffect, useRef, useState } from "react";
import {
  fastComputers,
  saveFastComputers,
  saveUndoDelayMs,
  UNDO_CHOICES,
  undoDelayMs,
} from "../storage";
import { useRoom } from "../store/room";

/**
 * This phone's play settings: how long a move waits with an Undo bar, and whether the
 * computers should hurry. Saved on the device; nothing here changes anyone else's game.
 * Native <dialog>, like the rules walkthrough: backdrop, focus trap and Esc for free.
 */
export function SettingsDialog({ onClose }: { onClose(): void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const send = useRoom((s) => s.send);
  const [undo, setUndo] = useState(undoDelayMs);
  const [fast, setFast] = useState(fastComputers);

  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);

  const pickUndo = (ms: number) => {
    setUndo(ms);
    saveUndoDelayMs(ms);
  };
  const toggleFast = () => {
    const next = !fast;
    setFast(next);
    saveFastComputers(next);
    send({ type: "setPace", fast: next });
  };

  return (
    <dialog
      ref={ref}
      aria-label="Settings"
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={() => {}}
      className="m-auto w-[min(24rem,calc(100vw-2rem))] rounded-3xl bg-paper p-0 text-ink shadow-2xl backdrop:bg-ink/45"
    >
      <div className="flex flex-col gap-6 p-5">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-2xl font-black">Settings</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex size-9 items-center justify-center rounded-full bg-ink/8 text-lg font-bold"
          >
            ✕
          </button>
        </div>

        <section className="flex flex-col gap-2">
          <h3 className="font-display text-lg font-black leading-tight">Undo time</h3>
          <p className="text-sm text-ink/60">
            How long a card waits before it's played, so you can take it back.
          </p>
          {/* biome-ignore lint/a11y/useSemanticElements: a segmented control, not a fieldset. */}
          <div role="group" aria-label="Undo time" className="flex rounded-2xl ring-2 ring-ink/15">
            {UNDO_CHOICES.map((c) => (
              <button
                type="button"
                key={c.ms}
                aria-pressed={undo === c.ms}
                onClick={() => pickUndo(c.ms)}
                className={`flex-1 py-2 text-sm font-semibold first:rounded-l-2xl last:rounded-r-2xl ${
                  undo === c.ms ? "bg-ink text-paper" : "text-ink/70"
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>
        </section>

        <section className="flex items-start justify-between gap-4">
          <div>
            <h3 className="font-display text-lg font-black leading-tight">Fast computers</h3>
            <p className="text-sm text-ink/60">
              Computers move quicker when everyone at the table has this on.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={fast}
            aria-label="Fast computers"
            onClick={toggleFast}
            className={`relative mt-1 h-8 w-14 shrink-0 rounded-full transition-colors ${
              fast ? "bg-leaf" : "bg-ink/20"
            }`}
          >
            <span
              className={`absolute top-1 left-1 size-6 rounded-full bg-paper shadow transition-transform ${
                fast ? "translate-x-6" : ""
              }`}
            />
          </button>
        </section>

        <section className="flex flex-col gap-1 rounded-2xl bg-ink/5 p-3 text-sm text-ink/70">
          <p>
            <strong className="text-ink">Triple-tap</strong> a card to play it straight away, with
            no Undo.
          </p>
          <p>
            <strong className="text-ink">Space bar</strong> sends a waiting move now — and when
            you're playing alone, makes the computer move at once.
          </p>
        </section>
      </div>
    </dialog>
  );
}
