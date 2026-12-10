// The game being played (or just finished): its board, what's next, and who's away.

import { getGame } from "@fg/games";
import type { StateMessage } from "@fg/protocol";
import { Button } from "../../components/ui";
import { gameUi } from "../../games/registry";
import { countFits } from "../../player-counts";
import { useRoom } from "../../store/room";
import { GamePicker } from "./game-picker";
import { Centered, isSpectator, shownSeat } from "./shared";
import { UndoableGame } from "./undoable-game";

export function GameArea({ state, me }: { state: StateMessage; me: string }) {
  const send = useRoom((s) => s.send);
  const conn = useRoom((s) => s.conn);
  const perspective = useRoom((s) => s.perspective);
  const Game = gameUi(state.gameId)?.Board;
  const def = getGame(state.gameId ?? "");
  // Games with hidden hands send no view to anyone without a seat.
  if (Game && def && state.view === undefined && def.allowSpectators === false) {
    return (
      <Centered>
        <p className="font-display text-xl font-bold">{def.name} can't be watched</p>
        <p className="text-ink/60">Hands are secret. You can join the next game.</p>
      </Centered>
    );
  }
  if (!Game || state.view === undefined) return <Centered>Unknown game</Centered>;
  const shown = shownSeat(state, me, perspective);
  const readOnly = shown !== me || isSpectator(state, me);

  return (
    <section className="flex flex-col gap-8">
      {state.room.status === "playing" && <AbsentPlayers state={state} me={me} />}
      {state.room.status === "over" && <NextGameBar state={state} me={me} />}
      <UndoableGame
        key={state.gameId}
        gameId={state.gameId ?? ""}
        Game={Game}
        view={state.view}
        me={shown}
        readOnly={readOnly}
        activePlayers={state.activePlayers ?? []}
        gamePlayers={state.gamePlayers ?? []}
        players={state.room.players}
        canAct={conn === "open" && !readOnly}
        send={(action) => send({ type: "action", action })}
      />
      {/* Non-hosts already see "Waiting for …" in the bar at the top. */}
      {state.room.status === "over" && state.room.hostId === me && (
        <div id="next-game" className="scroll-mt-4">
          <GamePicker state={state} me={me} label="Start game" />
        </div>
      )}
    </section>
  );
}

/**
 * At the top once a game ends, so nobody has to scroll past the board to play on: the host
 * gets "Play again" (a rematch) and a jump to the game list below; everyone else sees
 * who they're waiting for.
 */
function NextGameBar({ state, me }: { state: StateMessage; me: string }) {
  const send = useRoom((s) => s.send);
  const conn = useRoom((s) => s.conn);
  const def = getGame(state.gameId ?? "");
  if (state.room.hostId !== me) {
    const host = state.room.players.find((p) => p.id === state.room.hostId)?.name ?? "the host";
    return (
      <p className="rounded-2xl bg-white/70 px-4 py-3 text-center text-ink/60 ring-2 ring-ink/10">
        Waiting for {host} to start the next game…
      </p>
    );
  }
  const connected = state.room.players.filter((p) => p.connected).length;
  const hasBots = state.room.players.some((p) => p.bot);
  const fits = !!def && (!hasBots || !!def.bot) && countFits(def, connected);
  return (
    <div className="flex gap-3" data-next-game="">
      <Button
        className="flex-1"
        disabled={!fits || conn !== "open"}
        title={fits ? undefined : "Not the right number of players for this game"}
        onClick={() => send({ type: "rematch" })}
      >
        Play again
      </Button>
      <Button
        variant="secondary"
        onClick={() => document.getElementById("next-game")?.scrollIntoView({ behavior: "smooth" })}
      >
        Other games ↓
      </Button>
    </div>
  );
}

/** Tells everyone who the game is waiting on while offline; the host can skip them. */
function AbsentPlayers({ state, me }: { state: StateMessage; me: string }) {
  const send = useRoom((s) => s.send);
  const absent = state.room.players.filter(
    (p) => !p.connected && (state.activePlayers ?? []).includes(p.id),
  );
  if (absent.length === 0) return null;
  const canSkip = state.room.hostId === me && !!getGame(state.gameId ?? "")?.skipAction;
  const names = absent.map((p) => p.name).join(", ");
  return (
    <div className="flex items-center justify-between gap-3 rounded-2xl bg-sun/30 px-4 py-3 text-sm">
      <span>
        Waiting on <strong>{names}</strong> (offline)
      </span>
      {canSkip && (
        <button
          type="button"
          onClick={() => send({ type: "skip" })}
          className="shrink-0 rounded-xl bg-ink px-3 py-1.5 font-bold text-paper"
        >
          Skip
        </button>
      )}
    </div>
  );
}
