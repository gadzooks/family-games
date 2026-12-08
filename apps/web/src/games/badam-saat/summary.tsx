import { type BadamView, cardPoints, leaders, suitOf } from "@fg/game-badam-saat";
import { useEffect, useRef } from "react";
import { Button } from "../../components/ui";
import { cardLabel, seatColor, suitText } from "../shared/cards";

/** End of a round: everyone's leftover cards face-up, with what each card cost them. */
export function RoundSummary({ view, nameOf }: { view: BadamView; nameOf(id: string): string }) {
  const last = view.lastRound;
  if (!last) return null;
  const over = view.phase === "over";
  const winners = over ? leaders(view.totals) : [];
  const order = [...view.seats].sort((a, b) =>
    over
      ? (view.totals[a] ?? 0) - (view.totals[b] ?? 0)
      : (last.scores[a] ?? 0) - (last.scores[b] ?? 0),
  );
  return (
    <section className="flex flex-col gap-3" data-summary="">
      <h2 className="text-center font-display text-xl font-black">
        {over ? "Final scores" : `End of round ${last.round}`}
        <span className="block text-sm font-semibold text-ink/60">
          {nameOf(last.winner)} went out first — each card left costs its distance from 7
        </span>
      </h2>
      <ul className="flex flex-col gap-2">
        {order.map((id) => {
          const left = last.hands[id] ?? [];
          return (
            <li
              key={id}
              className={`flex flex-col gap-1.5 rounded-2xl bg-white p-3 ring-2 ${
                winners.includes(id) ? "ring-sun" : "ring-ink/10"
              }`}
              data-score-row={id}
            >
              <div className="flex items-center gap-2">
                <span className={`size-2.5 rounded-full ${seatColor(view.seats, id)}`} />
                <span className="flex-1 truncate font-display font-bold">
                  {winners.includes(id) && "🏆 "}
                  {nameOf(id)}
                </span>
                <span className="text-sm text-ink/60 tabular-nums">+{last.scores[id] ?? 0}</span>
                <span className="w-12 text-right font-display text-lg font-black tabular-nums">
                  {view.totals[id] ?? 0}
                </span>
              </div>
              {left.length === 0 ? (
                <p className="text-sm text-leaf font-semibold">🎉 Out of cards — 0 points</p>
              ) : (
                <div className="flex flex-wrap gap-1">
                  {left.map((card) => (
                    <span
                      key={card}
                      className={`flex items-baseline gap-0.5 rounded-md bg-paper px-1.5 py-0.5 text-sm font-bold ring-1 ring-ink/10 ${suitText(suitOf(card))}`}
                    >
                      {cardLabel(card)}
                      <span className="text-xs text-ink/50">{cardPoints(card)}</span>
                    </span>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * The score card: points per round and running totals, lowest first. A native <dialog>
 * (showModal gives the backdrop, focus trap and Esc for free).
 */
export function ScoreCard({
  view,
  nameOf,
  onClose,
}: {
  view: BadamView;
  nameOf(id: string): string;
  onClose(): void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    // No cleanup: unmounting removes the dialog (see components/rules-dialog.tsx).
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);
  const best = view.roundScores.length ? leaders(view.totals) : [];
  const order = [...view.seats].sort((a, b) => (view.totals[a] ?? 0) - (view.totals[b] ?? 0));
  return (
    <dialog
      ref={ref}
      aria-label="Score card"
      onClose={onClose}
      className="m-auto w-[min(28rem,calc(100vw-1.5rem))] rounded-3xl bg-paper p-5 text-ink shadow-2xl backdrop:bg-ink/50"
      data-score-card=""
    >
      <div className="flex flex-col gap-4">
        <h2 className="text-center font-display text-2xl font-black">
          {view.phase === "over" ? "Final scores" : "Score card"}
          <span className="block text-sm font-semibold text-ink/60">
            {view.phase === "over" ? "Lowest total wins" : "Lowest total is winning"}
          </span>
        </h2>
        {view.roundScores.length === 0 ? (
          <p className="text-center text-ink/60">No rounds finished yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-center text-lg tabular-nums">
              <thead>
                <tr className="text-sm text-ink/50">
                  <th className="text-left font-semibold">Player</th>
                  {view.roundScores.map((_, i) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: rounds are positional.
                    <th key={i} className="px-1 font-semibold">
                      R{i + 1}
                    </th>
                  ))}
                  <th className="pl-2 font-semibold">Total</th>
                </tr>
              </thead>
              <tbody>
                {order.map((id) => (
                  <tr key={id} className="border-t border-ink/10" data-score-card-row={id}>
                    <td className="py-2 text-left font-display font-bold whitespace-nowrap">
                      <span
                        className={`mr-1.5 inline-block size-2.5 rounded-full ${seatColor(view.seats, id)}`}
                      />
                      {best.includes(id) && "🏆 "}
                      {nameOf(id)}
                    </td>
                    {view.roundScores.map((r, i) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: rounds are positional.
                      <td key={i} className={`px-1 ${r[id] === 0 ? "font-bold text-leaf" : ""}`}>
                        {r[id] ?? 0}
                      </td>
                    ))}
                    <td className="pl-2 font-display text-xl font-black">{view.totals[id] ?? 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Button onClick={() => ref.current?.close()}>Close</Button>
      </div>
    </dialog>
  );
}
