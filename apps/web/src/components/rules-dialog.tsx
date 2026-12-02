import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import type { RuleStep } from "../games/types";
import { Button } from "./ui";

/**
 * A game's "How to play" walkthrough as a card deck: Back/Next, dots, arrow keys and
 * swipes. Skip (or Esc) closes it at any point. Uses the native <dialog> element, whose
 * showModal() gives us the backdrop, focus trapping and Esc handling for free.
 */
export function RulesDialog({
  gameName,
  steps,
  onClose,
}: {
  gameName: string;
  steps: RuleStep[];
  onClose(): void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [at, setAt] = useState(0);
  const swipeFrom = useRef<number | null>(null);

  useEffect(() => {
    // No cleanup: unmounting removes the dialog from the page. (Calling close() there would
    // fire onClose, which in dev's StrictMode double-mount would shut it straight away.)
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);

  const step = steps[at];
  if (!step) return null;
  const last = at === steps.length - 1;
  const go = (to: number) => setAt(Math.max(0, Math.min(steps.length - 1, to)));

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "ArrowRight") go(at + 1);
    if (e.key === "ArrowLeft") go(at - 1);
  }

  return (
    <dialog
      ref={ref}
      aria-label={`How to play ${gameName}`}
      // Esc fires "cancel" then "close"; either way the walkthrough is done.
      onClose={onClose}
      onKeyDown={onKeyDown}
      onPointerDown={(e) => {
        swipeFrom.current = e.clientX;
      }}
      onPointerUp={(e) => {
        if (swipeFrom.current === null) return;
        const dx = e.clientX - swipeFrom.current;
        swipeFrom.current = null;
        if (Math.abs(dx) > 50) go(dx < 0 ? at + 1 : at - 1);
      }}
      className="m-auto w-[min(26rem,calc(100vw-2rem))] touch-pan-y rounded-3xl bg-paper p-5 text-ink shadow-2xl backdrop:bg-ink/50"
    >
      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold uppercase tracking-wide text-ink/50">
            How to play {gameName} · {at + 1}/{steps.length}
          </span>
          <button
            type="button"
            onClick={() => ref.current?.close()}
            className="rounded-full px-3 py-1 text-sm font-semibold text-ink/60 ring-2 ring-ink/10 hover:ring-ink/30"
          >
            Skip
          </button>
        </div>

        {/* key={at} restarts the demo's loop each time its card is shown. */}
        {step.Demo && (
          <div
            key={at}
            className="flex h-44 items-center justify-center rounded-2xl bg-white px-3 ring-2 ring-ink/5"
          >
            <step.Demo />
          </div>
        )}

        <div className="min-h-28">
          <h2 className="font-display text-2xl font-black">{step.title}</h2>
          <div className="mt-1 text-ink/75">{step.body}</div>
        </div>

        <div className="flex justify-center gap-1.5">
          {steps.map((s, i) => (
            <button
              type="button"
              key={s.title}
              onClick={() => go(i)}
              aria-label={`Rule ${i + 1}: ${s.title}`}
              aria-current={i === at ? "step" : undefined}
              className={`size-2.5 rounded-full transition ${i === at ? "scale-125 bg-ink" : "bg-ink/20"}`}
            />
          ))}
        </div>
        <div className="flex items-center justify-between gap-3">
          <Button variant="secondary" onClick={() => go(at - 1)} disabled={at === 0}>
            Back
          </Button>
          <Button
            className="whitespace-nowrap"
            onClick={() => (last ? ref.current?.close() : go(at + 1))}
            autoFocus
          >
            {last ? "Let's play!" : "Next"}
          </Button>
        </div>
      </div>
    </dialog>
  );
}
