import type { ReactNode } from "react";
import { Button } from "../../components/ui";
import { useModal } from "../../hooks/use-modal";

/**
 * The frame of a card game's score card: "Score card" (or "Final scores" once the game is
 * over) with a line on how it's scored, and the game's own table below, and Close. A native <dialog>:
 * showModal gives the backdrop, focus trap and Esc.
 */
export function ScoreCardDialog({
  over,
  note,
  onClose,
  children,
}: {
  over: boolean;
  /** How the game is scored, under the title. */
  note: ReactNode;
  onClose(): void;
  children: ReactNode;
}) {
  const ref = useModal();
  return (
    <dialog
      ref={ref}
      aria-label="Score card"
      onClose={onClose}
      className="m-auto w-[min(28rem,calc(100vw-1.5rem))] rounded-3xl bg-paper p-5 text-ink shadow-2xl backdrop:bg-night/50"
      data-score-card=""
    >
      <div className="flex flex-col gap-4">
        <h2 className="text-center font-display text-2xl font-black">
          {over ? "Final scores" : "Score card"}
          <span className="block text-sm font-semibold text-ink/60">{note}</span>
        </h2>
        {children}
        <Button onClick={() => ref.current?.close()}>Close</Button>
      </div>
    </dialog>
  );
}
