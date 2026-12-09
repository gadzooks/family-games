import { type FiveView, leaders } from "@fg/game-five-three-two";
import { useEffect, useRef } from "react";
import { Button } from "../../components/ui";
import { seatColor } from "../shared/cards";
import { signed, tableTrick } from "./logic";

/** Green for a plus, red for a minus. */
const tone = (n: number) => (n > 0 ? "text-leaf" : n < 0 ? "text-berry" : "text-ink/60");

/** What a round's score means for the next deal, in words. */
function nextDeal(score: number): string {
  if (score > 0) return `takes ${score} card${score > 1 ? "s" : ""} next round`;
  if (score < 0) return `gives ${-score} card${score < -1 ? "s" : ""} next round`;
  return "made it exactly";
}

/** End of a round: who won how many tricks against their target. */
export function RoundSummary({ view, nameOf }: { view: FiveView; nameOf(id: string): string }) {
  const last = view.lastRound;
  if (!last) return null;
  const over = view.phase === "over";
  const winners = over ? leaders(view.totals) : [];
  const order = [...view.seats].sort((a, b) =>
    over
      ? (view.totals[b] ?? 0) - (view.totals[a] ?? 0)
      : (last.scores[b] ?? 0) - (last.scores[a] ?? 0),
  );
  return (
    <section className="flex flex-col gap-2" data-summary="">
      <h2 className="text-center font-display text-xl font-black">
        {over ? "Final scores" : `End of round ${last.round}`}
      </h2>
      <ul className="flex flex-col gap-2">
        {order.map((id) => {
          const score = last.scores[id] ?? 0;
          return (
            <li
              key={id}
              className={`flex items-center gap-3 rounded-2xl bg-white px-3 py-2.5 ring-2 ${
                winners.includes(id) ? "ring-sun" : "ring-ink/10"
              }`}
              data-score-row={id}
            >
              <span className={`size-3 shrink-0 rounded-full ${seatColor(view.seats, id)}`} />
              <span className="flex min-w-0 flex-1 flex-col leading-tight">
                <span className="truncate font-display text-lg font-bold">
                  {winners.includes(id) && "🏆 "}
                  {nameOf(id)}
                </span>
                <span className="text-sm text-ink/60">
                  won {last.tricks[id] ?? 0}, needed {last.targets[id] ?? 0}
                  {!over && ` · ${nextDeal(score)}`}
                </span>
              </span>
              <span className={`font-display text-xl font-black tabular-nums ${tone(score)}`}>
                {signed(score)}
              </span>
              <span className="w-10 text-right font-display text-lg font-black tabular-nums text-ink/70">
                {signed(view.totals[id] ?? 0)}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * Laid over the bottom of the felt while the round's last trick is still showing: who
 * took it, and each player's tricks against their target with the round's score.
 */
export function RoundStrip({
  view,
  me,
  nameOf,
}: {
  view: FiveView;
  me: string;
  nameOf(id: string): string;
}) {
  const last = view.lastRound;
  if (!last) return null;
  const { winner } = tableTrick(view);
  return (
    <div
      className="absolute inset-x-2 bottom-2 flex flex-col gap-1.5 rounded-2xl bg-ink/80 px-3 py-2 text-paper shadow-lg backdrop-blur-sm motion-safe:animate-undo-in"
      data-round-strip=""
    >
      <p className="text-center text-sm font-semibold text-paper/80">
        End of round {last.round}
        {winner && ` · ${winner === me ? "You" : nameOf(winner)} took the last trick`}
      </p>
      <ul className="flex justify-around gap-2">
        {view.seats.map((id) => {
          const score = last.scores[id] ?? 0;
          return (
            <li key={id} className="flex min-w-0 flex-col items-center leading-tight">
              <span className="flex max-w-full items-center gap-1 truncate text-sm font-bold">
                <span className={`size-2.5 shrink-0 rounded-full ${seatColor(view.seats, id)}`} />
                {nameOf(id)}
              </span>
              <span className="tabular-nums">
                <span className="text-paper/70">
                  {last.tricks[id] ?? 0}/{last.targets[id] ?? 0}
                </span>{" "}
                <span
                  className={`font-display text-lg font-black ${
                    score > 0 ? "text-leaf" : score < 0 ? "text-[#ff8fa8]" : "text-paper"
                  }`}
                >
                  {signed(score)}
                </span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * The score card: tricks over (+) or under (−) target per round, and running totals,
 * highest first. A native <dialog> (showModal gives the backdrop, focus trap and Esc).
 */
export function ScoreCard({
  view,
  nameOf,
  onClose,
}: {
  view: FiveView;
  nameOf(id: string): string;
  onClose(): void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);
  const best = view.roundScores.length ? leaders(view.totals) : [];
  const order = [...view.seats].sort((a, b) => (view.totals[b] ?? 0) - (view.totals[a] ?? 0));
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
            +1 for each trick over your target, −1 for each one short. Highest total wins.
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
                      <td key={i} className={`px-1 ${tone(r[id] ?? 0)}`}>
                        {signed(r[id] ?? 0)}
                      </td>
                    ))}
                    <td className="pl-2 font-display text-xl font-black">
                      {signed(view.totals[id] ?? 0)}
                    </td>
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
