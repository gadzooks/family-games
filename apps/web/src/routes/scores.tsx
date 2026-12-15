import type { LeaderboardResponse, Me, ProfileSummary } from "@fg/protocol";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { shownGames } from "../games/registry";
import {
  fetchLeaderboard,
  fetchMe,
  listProfiles,
  resetPin,
  setHidden,
  signOut,
} from "../net/accounts";

type Vs = "family" | "computers";

/** Win rate as a whole percentage ("—" before any games). */
export const winRate = (wins: number, played: number) =>
  played === 0 ? "—" : `${Math.round((wins / played) * 100)}%`;

/**
 * The family leaderboard: wins and games played per person, for one game or all of them,
 * family games and games against computers kept apart. Signed in, you can also keep your
 * scores private here; the admin can reset someone's forgotten PIN.
 */
export default function Scores() {
  const [game, setGame] = useState<string | null>(null);
  const [vs, setVs] = useState<Vs>("family");
  const [board, setBoard] = useState<LeaderboardResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [me, setMe] = useState<Me | null>(null);

  useEffect(() => {
    fetchMe().then(setMe);
  }, []);

  useEffect(() => {
    setFailed(false);
    fetchLeaderboard(game, vs)
      .then(setBoard)
      .catch(() => setFailed(true));
  }, [game, vs]);

  async function togglePrivate(hidden: boolean) {
    setMe(await setHidden(hidden));
    setBoard(await fetchLeaderboard(game, vs));
  }

  const tab = (active: boolean) =>
    `shrink-0 rounded-full px-3 py-1.5 text-sm font-bold transition ${
      active ? "bg-ink text-paper" : "bg-white text-ink/70 ring-1 ring-ink/10"
    }`;

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col gap-5 p-6 pt-8">
      <header className="flex items-baseline justify-between">
        <h1 className="font-display text-4xl font-black tracking-tight">🏆 Scores</h1>
        <Link to="/" className="text-sm font-semibold text-ink/50 underline underline-offset-4">
          Home
        </Link>
      </header>

      <nav aria-label="Game" className="-mx-6 flex gap-2 overflow-x-auto px-6 pb-1">
        <button type="button" className={tab(game === null)} onClick={() => setGame(null)}>
          All games
        </button>
        {shownGames.map((g) => (
          <button
            key={g.id}
            type="button"
            className={tab(game === g.id)}
            onClick={() => setGame(g.id)}
          >
            {g.name}
          </button>
        ))}
      </nav>

      <div role="radiogroup" aria-label="Opponents" className="grid grid-cols-2 gap-2">
        {(["family", "computers"] as const).map((v) => (
          // biome-ignore lint/a11y/useSemanticElements: a two-button segmented control.
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={vs === v}
            className={tab(vs === v)}
            onClick={() => setVs(v)}
          >
            {v === "family" ? "With family" : "Vs computers"}
          </button>
        ))}
      </div>

      {failed ? (
        <p role="alert" className="font-medium text-berry">
          Couldn't load the scores. Check your connection.
        </p>
      ) : !board ? (
        <p className="text-ink/50">Loading…</p>
      ) : board.rows.length === 0 ? (
        <p className="text-ink/50">
          No games yet. Sign in with “Who's playing?” on the home page, and finished games show up
          here.
        </p>
      ) : (
        <table className="w-full text-left">
          <thead className="text-xs uppercase tracking-wide text-ink/45">
            <tr>
              <th className="py-1 font-semibold">#</th>
              <th className="py-1 font-semibold">Player</th>
              <th className="py-1 text-right font-semibold">Wins</th>
              <th className="py-1 text-right font-semibold">Played</th>
              <th className="py-1 text-right font-semibold">Win %</th>
            </tr>
          </thead>
          <tbody>
            {board.rows.map((r, i) => (
              <tr
                key={r.profileId}
                data-row={r.profileId}
                className={`border-t border-ink/10 ${r.profileId === me?.id ? "font-bold" : ""}`}
              >
                <td className="py-2 text-ink/50">{i + 1}</td>
                <td className="py-2">
                  {r.name}
                  {r.streak >= 2 && (
                    <span
                      className="ml-1.5 rounded-full bg-gradient-to-r from-sun to-q-red px-1.5 py-0.5 text-xs font-bold text-paper"
                      title={`${r.streak} wins in a row (best ${r.best})`}
                    >
                      🔥{r.streak}
                    </span>
                  )}
                  {r.hidden && (
                    <span className="ml-1 text-xs font-normal text-ink/50">🔒 only you</span>
                  )}
                </td>
                <td className="py-2 text-right">{r.wins}</td>
                <td className="py-2 text-right">{r.played}</td>
                <td className="py-2 text-right">{winRate(r.wins, r.played)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {me && (
        <section className="flex flex-col gap-3 rounded-2xl bg-white p-4 ring-1 ring-ink/10">
          <h2 className="font-display text-lg font-black">{me.name}</h2>
          <label className="flex items-center justify-between gap-3">
            <span>
              Keep my scores private
              <span className="block text-xs text-ink/45">Only you will see your row.</span>
            </span>
            <input
              type="checkbox"
              className="size-5 accent-ink"
              checked={me.hidden}
              onChange={(e) => void togglePrivate(e.target.checked)}
            />
          </label>
          <button
            type="button"
            onClick={() => signOut().then(() => setMe(null))}
            className="self-start text-sm font-semibold text-ink/50 underline underline-offset-4"
          >
            Sign out of this phone
          </button>
        </section>
      )}

      {me?.isAdmin && <AdminPins me={me} />}
    </main>
  );
}

/** Admin only: reset someone's forgotten PIN (they pick a new one when they next sign in). */
function AdminPins({ me }: { me: Me }) {
  const [people, setPeople] = useState<ProfileSummary[]>([]);
  /** The person whose Reset was tapped once: a second tap confirms. */
  const [asking, setAsking] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    listProfiles().then(setPeople, () => undefined);
  }, []);

  async function reset(p: ProfileSummary) {
    if (asking !== p.id) return setAsking(p.id);
    setAsking(null);
    try {
      await resetPin(p.id);
      setNote(`${p.name} picks a new PIN next time they sign in.`);
      setPeople(await listProfiles());
    } catch {
      setNote(`Couldn't reset ${p.name}'s PIN. Try again.`);
    }
  }

  return (
    <section className="flex flex-col gap-2 rounded-2xl bg-white p-4 ring-1 ring-ink/10">
      <h2 className="font-display text-lg font-black">Family (admin)</h2>
      {people
        .filter((p) => p.id !== me.id)
        .map((p) => (
          <div key={p.id} className="flex items-center justify-between gap-3">
            <span>
              {p.name}
              {p.needsPin && <span className="ml-1 text-xs text-ink/45">(needs a new PIN)</span>}
            </span>
            <button
              type="button"
              onClick={() => void reset(p)}
              className="rounded-xl px-3 py-1 text-sm font-bold ring-2 ring-ink/15"
            >
              {asking === p.id ? "Sure? Reset" : "Reset PIN"}
            </button>
          </div>
        ))}
      {note && <p className="text-sm text-ink/60">{note}</p>}
    </section>
  );
}
