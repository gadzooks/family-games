import { type BadamView, cardPoints, leaders, suitOf } from "@fg/game-badam-saat";
import { cardLabel, seatColor, suitText } from "./cards";

/** End of a round: everyone's leftover cards face-up with their points, then the totals. */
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
        {over ? "Final scores" : `Round ${last.round} of ${view.rounds}`}
        <span className="block text-sm font-semibold text-ink/60">
          {nameOf(last.winner)} went out{over ? ` in round ${last.round}` : ""} — lowest total wins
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
                <p className="text-sm text-leaf font-semibold">🎉 Out of cards</p>
              ) : (
                <div className="flex flex-wrap gap-1">
                  {left.map((card) => (
                    <span
                      key={card}
                      className={`flex items-baseline gap-0.5 rounded-md bg-paper px-1.5 py-0.5 text-xs font-bold ring-1 ring-ink/10 ${suitText(suitOf(card))}`}
                    >
                      {cardLabel(card)}
                      <span className="text-[10px] text-ink/50">{cardPoints(card)}</span>
                    </span>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <ScoresByRound view={view} nameOf={nameOf} />
    </section>
  );
}

/** Round-by-round points, collapsed by default. */
export function ScoresByRound({ view, nameOf }: { view: BadamView; nameOf(id: string): string }) {
  if (view.roundScores.length === 0) return null;
  return (
    <details className="rounded-2xl bg-white/70 p-2 ring-2 ring-ink/5">
      <summary className="cursor-pointer px-1 text-sm font-semibold text-ink/70">
        Scores by round
      </summary>
      <table className="mt-2 w-full text-center text-sm tabular-nums">
        <thead>
          <tr className="text-xs text-ink/50">
            <th className="text-left font-semibold">Player</th>
            {view.roundScores.map((_, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: rounds are positional.
              <th key={i} className="font-semibold">
                R{i + 1}
              </th>
            ))}
            <th className="font-semibold">Total</th>
          </tr>
        </thead>
        <tbody>
          {view.seats.map((id) => (
            <tr key={id} className="border-t border-ink/5">
              <td className="py-1 text-left font-semibold">{nameOf(id)}</td>
              {view.roundScores.map((r, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: rounds are positional.
                <td key={i}>{r[id] ?? 0}</td>
              ))}
              <td className="font-display font-black">{view.totals[id] ?? 0}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}
