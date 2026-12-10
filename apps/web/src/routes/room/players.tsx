// The row of players (name chips, scores, who's up) and the "viewing as" banner.

import type { PublicPlayer, StateMessage } from "@fg/protocol";
import { useRoom } from "../../store/room";
import { canViewAs, isSpectator, shownSeat } from "./shared";

export function Players({ state, me }: { state: StateMessage; me: string }) {
  const send = useRoom((s) => s.send);
  const perspective = useRoom((s) => s.perspective);
  const setPerspective = useRoom((s) => s.setPerspective);
  const active = new Set(state.activePlayers ?? []);
  const seated = new Set(state.gamePlayers ?? []);
  const viewAs = canViewAs(state);
  const shown = shownSeat(state, me, perspective);
  const spectators = state.room.spectators;
  // Once a game ends, everyone who played it either won or lost (a draw marks nobody).
  const winners = new Set(state.result?.winners ?? []);
  const outcomeOf = (id: string): Outcome | undefined =>
    state.room.status !== "over" || winners.size === 0 || !seated.has(id)
      ? undefined
      : winners.has(id)
        ? "won"
        : "lost";
  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-wrap gap-2">
        {state.room.players.map((p: PublicPlayer) => {
          // Tap a seated player's chip to see the game as they see it; tap yourself to go back.
          const tappable = viewAs && seated.has(p.id);
          const viewing = tappable && shown === p.id && p.id !== me;
          // The host can take a computer player out between games.
          const removable = p.bot && state.room.hostId === me && state.room.status !== "playing";
          const outcome = outcomeOf(p.id);
          const chip = (
            <>
              {p.bot ? (
                <span title="computer player">🤖</span>
              ) : (
                <span
                  className={`size-2 rounded-full ${p.connected ? "bg-leaf" : "bg-ink/20"}`}
                  title={p.connected ? "online" : "offline"}
                />
              )}
              {p.name}
              {p.id === me && <span className="text-ink/40">(you)</span>}
              {p.id === state.room.hostId && <span title="host">👑</span>}
              {outcome === "won" && (
                <span className="inline-block motion-safe:animate-trophy" title="winner">
                  🏆
                </span>
              )}
              {viewing && <span title="viewing their screen">👀</span>}
            </>
          );
          const cls = `flex items-center gap-2 rounded-full px-3 py-1 text-sm font-medium ring-2 ${
            viewing
              ? "ring-berry bg-berry/10"
              : outcome === "won"
                ? "ring-sun bg-sun/25 motion-safe:animate-winner-glow"
                : outcome === "lost"
                  ? "ring-ink/10 opacity-60 motion-safe:animate-loser-slump"
                  : active.has(p.id) && state.room.status === "playing"
                    ? "ring-sun bg-sun/20"
                    : "ring-ink/10"
          }`;
          return (
            <li
              key={p.id}
              data-result={outcome}
              className={`relative ${outcome === "won" ? "motion-safe:animate-winner-hop" : ""}`}
            >
              {tappable ? (
                <button
                  type="button"
                  className={cls}
                  onClick={() => setPerspective(p.id === me ? null : p.id)}
                  title={p.id === me ? "Your sheet" : `See ${p.name}'s screen`}
                >
                  {chip}
                </button>
              ) : (
                <span className={cls}>
                  {chip}
                  {removable && (
                    <button
                      type="button"
                      onClick={() => send({ type: "removeBot", playerId: p.id })}
                      className="-mr-1 rounded-full px-1 text-ink/40 hover:text-berry"
                      aria-label={`Remove ${p.name}`}
                      title={`Remove ${p.name}`}
                    >
                      ✕
                    </button>
                  )}
                </span>
              )}
              {outcome && <ResultFlair outcome={outcome} />}
            </li>
          );
        })}
      </ul>
      {spectators.length > 0 && (
        <p className="px-1 text-xs text-ink/50">
          👀 Watching:{" "}
          {spectators.map((p) => (p.id === me ? `${p.name} (you)` : p.name)).join(", ")}
        </p>
      )}
    </div>
  );
}

type Outcome = "won" | "lost";

/** Where the sparkles round a winner's chip sit, and when each one twinkles. */
const SPARKLES = [
  { at: "-top-2.5 -left-1.5", delayMs: 0 },
  { at: "-top-3 right-3", delayMs: 350 },
  { at: "-bottom-2.5 left-1/3", delayMs: 700 },
  { at: "-bottom-2 -right-1.5", delayMs: 1050 },
] as const;

/**
 * Decoration round a player's chip when a game ends: sparkles round a winner, a rain
 * cloud that drifts over a loser and moves on. Hidden for reduced motion.
 */
function ResultFlair({ outcome }: { outcome: Outcome }) {
  if (outcome === "lost") {
    return (
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -top-5 left-1/2 -ml-3 text-xl motion-safe:animate-rain-cloud motion-reduce:hidden"
      >
        🌧️
      </span>
    );
  }
  return SPARKLES.map((s) => (
    <span
      key={s.at}
      aria-hidden="true"
      className={`pointer-events-none absolute ${s.at} text-sm motion-safe:animate-twinkle motion-reduce:hidden`}
      style={{ animationDelay: `${s.delayMs}ms` }}
    >
      ✨
    </span>
  ));
}

/** Always-visible reminder that what you see isn't your own, playable screen. */
export function ViewingBanner({ state, me }: { state: StateMessage; me: string }) {
  const perspective = useRoom((s) => s.perspective);
  const setPerspective = useRoom((s) => s.setPerspective);
  const send = useRoom((s) => s.send);
  const spectator = isSpectator(state, me);
  const shown = shownSeat(state, me, perspective);
  if (!spectator && shown === me) return null;

  const nameOf = (id: string) => state.room.players.find((p) => p.id === id)?.name ?? "?";
  const between = state.room.status !== "playing";
  return (
    <div
      className="sticky top-2 z-10 flex items-center justify-between gap-3 rounded-2xl bg-berry px-4 py-3 text-sm text-white shadow-lg"
      data-viewing={shown === me ? "spectator" : shown}
    >
      <span>
        {spectator ? "👀 Spectating" : "👀 Read-only"}
        {shown !== me && (
          <>
            {" — viewing as "}
            <strong>{nameOf(shown)}</strong>
          </>
        )}
        {spectator && state.room.status === "playing" && (
          <span className="block text-xs text-white/70">Tap a name to switch.</span>
        )}
      </span>
      {spectator ? (
        between && (
          <button
            type="button"
            onClick={() => send({ type: "sit" })}
            className="shrink-0 rounded-xl bg-white px-3 py-1.5 font-bold text-berry"
          >
            Take a seat
          </button>
        )
      ) : (
        <button
          type="button"
          onClick={() => setPerspective(null)}
          className="shrink-0 rounded-xl bg-white px-3 py-1.5 font-bold text-berry"
        >
          Back to my sheet
        </button>
      )}
    </div>
  );
}
