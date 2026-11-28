import { COLORS, type QwixxState, type Sheet, scoreSheet } from "@fg/game-qwixx";
import { ROW } from "./styles";

export function FinalScores({
  state,
  winners,
  nameOf,
}: {
  state: QwixxState;
  winners: string[];
  nameOf(id: string): string;
}) {
  const rows = state.seats
    .map((id) => ({ id, score: scoreSheet(state.sheets[id] as Sheet) }))
    .sort((a, b) => b.score.total - a.score.total);

  return (
    <div className="overflow-hidden rounded-2xl bg-white ring-2 ring-ink/10">
      <table className="w-full text-center tabular-nums">
        <thead>
          <tr className="text-xs uppercase tracking-wide text-ink/50">
            <th className="py-2 pl-3 text-left font-semibold">Player</th>
            {COLORS.map((c) => (
              <th key={c} className="py-2">
                <span className={`inline-block size-3 rounded-full ${ROW[c].bg}`} title={c} />
              </th>
            ))}
            <th className="py-2 font-semibold">−</th>
            <th className="py-2 pr-3 font-semibold">Total</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ id, score }) => (
            <tr
              key={id}
              className={`border-t border-ink/5 ${winners.includes(id) ? "bg-sun/25" : ""}`}
            >
              <td className="py-2 pl-3 text-left font-semibold">
                {winners.includes(id) && "🏆 "}
                {nameOf(id)}
              </td>
              {COLORS.map((c) => (
                <td key={c} className="py-2">
                  {score.rows[c]}
                </td>
              ))}
              <td className="py-2 text-berry">{score.penalties || ""}</td>
              <td className="py-2 pr-3 font-display text-lg font-black">{score.total}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
