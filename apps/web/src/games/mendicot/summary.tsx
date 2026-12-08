import {
  type HandResult,
  leadingTeams,
  type MendiView,
  nextDealer,
  RUN_FOR_KOT,
  type Team,
  teamMembers,
  tensNeeded,
} from "@fg/game-mendicot";
import { useEffect, useRef } from "react";
import { Button } from "../../components/ui";
import { seatColor } from "../shared/cards";
import { handsWon, myTeam, teamName } from "./logic";
import { TenChip } from "./table";

const TEAMS: Team[] = [0, 1];

const kotText = (r: HandResult) =>
  r.kot === "tens" ? "all four tens" : r.kot === "run" ? `${RUN_FOR_KOT} hands in a row` : "";

interface Props {
  view: MendiView;
  me: string;
  nameOf(id: string): string;
}

/** Team discs and names, e.g. "● You & ● Asha". */
function Members({
  view,
  team,
  nameOf,
}: {
  view: MendiView;
  team: Team;
  nameOf(id: string): string;
}) {
  return (
    <span className="flex min-w-0 items-center gap-1 text-sm text-ink/60">
      {teamMembers(view.seats, team).map((id, i) => (
        <span key={id} className="flex min-w-0 items-center gap-1">
          {i > 0 && "&"}
          <span className={`size-2.5 shrink-0 rounded-full ${seatColor(view.seats, id)}`} />
          <span className="truncate">{nameOf(id)}</span>
        </span>
      ))}
    </span>
  );
}

/** End of a hand: which tens each team caught, who won it, and who deals next. */
export function HandSummary({ view, me, nameOf, onScores }: Props & { onScores(): void }) {
  const last = view.results.at(-1);
  if (!last) return null;
  const over = view.phase === "over";
  const winners = over ? leadingTeams(view) : [last.winner];
  const mine = myTeam(view, me);
  const order = mine === 0 ? TEAMS : ([1, 0] as Team[]);
  const dealer = view.seats[nextDealer(view.dealer, last)] as string;
  return (
    <section className="flex flex-col gap-2" data-summary="">
      <h2 className="text-center font-display text-xl font-black">
        {over
          ? winners.length === 2
            ? "Final scores — a tie!"
            : `🏆 ${teamName(view, me, winners[0] as Team, nameOf)} win the game!`
          : `Hand ${last.hand}: ${teamName(view, me, last.winner, nameOf)} win${
              last.kot ? " a Kot! 👑" : "!"
            }`}
      </h2>
      <ul className="flex flex-col gap-2">
        {order.map((team) => (
          <li
            key={team}
            className={`flex flex-col gap-1 rounded-2xl bg-white px-3 py-2.5 ring-2 ${
              winners.includes(team) ? "ring-sun" : "ring-ink/10"
            }`}
            data-team-row={team}
          >
            <div className="flex items-center gap-2">
              <span className="font-display text-lg font-black">
                {teamName(view, me, team, nameOf)}
              </span>
              <Members view={view} team={team} nameOf={nameOf} />
              <span className="ml-auto text-right font-display font-black tabular-nums">
                👑 {view.kots[team]}
              </span>
            </div>
            {!over && (
              <div className="flex flex-wrap items-center gap-1.5 text-sm text-ink/60">
                {view.tens[team].length === 0 && <span>No tens</span>}
                {view.tens[team].map((t) => (
                  <TenChip key={t} card={t} />
                ))}
                <span>
                  · needed {tensNeeded(team, last.dealerTeam)} · {last.tricks[team]} tricks
                </span>
              </div>
            )}
            {over && (
              <span className="text-sm text-ink/60">
                {handsWon(view.results, team)} hands won of {view.results.length}
              </span>
            )}
          </li>
        ))}
      </ul>
      {!over && (
        <p className="text-center text-ink/70">
          {last.kot && (
            <strong className="block text-ink">
              👑 Kot for {teamName(view, me, last.winner, nameOf)}: {kotText(last)}!
            </strong>
          )}
          {view.run && view.run.count > 1 && !last.kot && (
            <span className="block">
              {teamName(view, me, view.run.team, nameOf)} have won {view.run.count} in a row
              {` (${RUN_FOR_KOT} is a Kot)`}
            </span>
          )}
          Next: <strong className="text-ink">{nameOf(dealer)}</strong> deal
          {nameOf(dealer) === "You" ? "" : "s"}
        </p>
      )}
      <button
        type="button"
        onClick={onScores}
        className="self-center rounded-full bg-white px-4 py-1.5 font-bold ring-2 ring-ink/10 active:scale-95"
      >
        📋 Score card
      </button>
    </section>
  );
}

/**
 * The score card: every hand so far — who won it, how the tens split, any Kot — and each
 * team's Kots and hands won. A native <dialog> (showModal gives the backdrop, focus trap and Esc).
 */
export function ScoreCard({ view, me, nameOf, onClose }: Props & { onClose(): void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);
  const mine = myTeam(view, me);
  const order = mine === 0 ? TEAMS : ([1, 0] as Team[]);
  const best = view.results.length ? leadingTeams(view) : [];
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
            👑 A Kot is all four tens, or {RUN_FOR_KOT} hands in a row. Most Kots wins, then most
            hands.
          </span>
        </h2>
        <div className="grid grid-cols-2 gap-2">
          {order.map((team) => (
            <div
              key={team}
              className={`flex flex-col items-center rounded-2xl bg-white p-2 ring-2 ${
                best.length === 1 && best[0] === team ? "ring-sun" : "ring-ink/10"
              }`}
              data-score-card-team={team}
            >
              <span className="font-display text-lg font-black">
                {teamName(view, me, team, nameOf)}
              </span>
              <Members view={view} team={team} nameOf={nameOf} />
              <span className="mt-1 font-display text-2xl font-black tabular-nums">
                👑 {view.kots[team]}
              </span>
              <span className="text-sm text-ink/60">
                {handsWon(view.results, team)} hand{handsWon(view.results, team) === 1 ? "" : "s"}{" "}
                won
              </span>
            </div>
          ))}
        </div>
        {view.results.length === 0 ? (
          <p className="text-center text-ink/60">No hands finished yet.</p>
        ) : (
          <ol className="flex max-h-[40dvh] flex-col overflow-y-auto">
            {view.results.map((r) => (
              <li
                key={r.hand}
                className="flex items-center gap-2 border-t border-ink/10 py-1.5 tabular-nums"
              >
                <span className="w-8 text-sm text-ink/50">#{r.hand}</span>
                <span className="flex-1 font-display font-bold">
                  {teamName(view, me, r.winner, nameOf)} won
                  {r.kot && <span className="ml-1">👑</span>}
                </span>
                <span className="text-sm text-ink/60">
                  tens {r.tens[order[0] as Team]}–{r.tens[order[1] as Team]}
                </span>
              </li>
            ))}
          </ol>
        )}
        <Button onClick={() => ref.current?.close()}>Close</Button>
      </div>
    </dialog>
  );
}
