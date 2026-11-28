import { games, getGame } from "@fg/games";
import { type PublicPlayer, parseRoomCode, type StateMessage } from "@fg/protocol";
import { type FormEvent, useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { ChatPanel } from "../components/chat";
import { ConnectionBanner } from "../components/connection-banner";
import { ErrorToast } from "../components/toast";
import { Button, inputClass } from "../components/ui";
import { gameComponents } from "../games/registry";
import { useTurnCue } from "../hooks/use-turn-cue";
import { savedName, saveName } from "../storage";
import { useRoom } from "../store/room";

type Exists = "checking" | "yes" | "no";

export default function Room() {
  const code = parseRoomCode(useParams().code ?? "");
  const [name, setName] = useState(savedName);
  const [exists, setExists] = useState<Exists>("checking");

  useEffect(() => {
    if (!code) return;
    fetch(`/api/rooms/${code}`)
      .then((r) => setExists(r.ok ? "yes" : "no"))
      .catch(() => setExists("yes")); // offline? let the socket keep retrying
  }, [code]);

  if (!code || exists === "no") return <NotFound />;
  if (!name) return <NamePrompt onDone={setName} />;
  if (exists === "checking") return <Centered>Finding room…</Centered>;
  return <Connected code={code} name={name} />;
}

function Connected({ code, name }: { code: string; name: string }) {
  const { connect, disconnect, state, me, joinError } = useRoom();

  useEffect(() => {
    connect(code, name);
    return disconnect;
  }, [code, name, connect, disconnect]);

  useTurnCue(!!me && state?.room.status === "playing" && (state.activePlayers ?? []).includes(me));

  if (joinError) {
    return (
      <Centered>
        <p className="font-display text-2xl font-bold">Can't join right now</p>
        <p className="text-ink/60">{joinError}</p>
        <Link to="/" className="underline">
          Back home
        </Link>
      </Centered>
    );
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-6 p-4 pb-24">
      <ConnectionBanner />
      <RoomHeader code={code} />
      {!state || !me ? (
        <Centered>Joining…</Centered>
      ) : (
        <>
          <Players state={state} me={me} />
          {state.room.status === "lobby" ? (
            <Lobby state={state} me={me} />
          ) : (
            <GameArea state={state} me={me} />
          )}
        </>
      )}
      {state && me && <ChatPanel players={state.room.players} me={me} />}
      <ErrorToast />
    </main>
  );
}

function RoomHeader({ code }: { code: string }) {
  const conn = useRoom((s) => s.conn);
  const [copied, setCopied] = useState(false);

  async function share() {
    const url = `${location.origin}/room/${code}`;
    try {
      if (navigator.share) await navigator.share({ title: "Join my game", url });
      else {
        await navigator.clipboard.writeText(url);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }
    } catch {
      // User cancelled the share sheet.
    }
  }

  return (
    <header className="flex items-center justify-between">
      <Link to="/" className="font-display text-lg font-bold text-ink/50">
        ← Games
      </Link>
      <button
        type="button"
        onClick={share}
        className="flex items-center gap-2 rounded-full bg-white px-4 py-1.5 ring-2 ring-ink/10"
        title="Share room link"
      >
        <span
          className={`size-2.5 rounded-full ${conn === "open" ? "bg-leaf" : "animate-pulse bg-sun"}`}
          title={conn}
        />
        <span className="font-mono text-lg font-bold tracking-[0.25em]">{code}</span>
        <span className="text-xs font-semibold text-ink/50">{copied ? "Copied!" : "Share"}</span>
      </button>
    </header>
  );
}

function Players({ state, me }: { state: StateMessage; me: string }) {
  const active = new Set(state.activePlayers ?? []);
  return (
    <ul className="flex flex-wrap gap-2">
      {state.room.players.map((p: PublicPlayer) => (
        <li
          key={p.id}
          className={`flex items-center gap-2 rounded-full px-3 py-1 text-sm font-medium ring-2 ${
            active.has(p.id) && state.room.status === "playing"
              ? "ring-sun bg-sun/20"
              : "ring-ink/10"
          }`}
        >
          <span
            className={`size-2 rounded-full ${p.connected ? "bg-leaf" : "bg-ink/20"}`}
            title={p.connected ? "online" : "offline"}
          />
          {p.name}
          {p.id === me && <span className="text-ink/40">(you)</span>}
          {p.id === state.room.hostId && <span title="host">👑</span>}
        </li>
      ))}
    </ul>
  );
}

function GamePicker({ state, me, label }: { state: StateMessage; me: string; label: string }) {
  const send = useRoom((s) => s.send);
  const conn = useRoom((s) => s.conn);
  const isHost = state.room.hostId === me;
  const connected = state.room.players.filter((p) => p.connected).length;
  const options = Object.values(games);
  const [gameId, setGameId] = useState<string>(state.gameId ?? options[0]?.id ?? "");
  const def = getGame(gameId);

  if (!isHost) {
    const host = state.room.players.find((p) => p.id === state.room.hostId)?.name ?? "the host";
    const what = state.room.status === "lobby" ? "a game" : "the next game";
    return (
      <p className="text-center text-ink/60">
        Waiting for {host} to start {what}…
      </p>
    );
  }

  const fits = def && connected >= def.minPlayers && connected <= def.maxPlayers;
  // After a game, choosing the same game is a rematch (next player goes first).
  const isRematch = state.room.status === "over" && gameId === state.gameId;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        {options.map((g) => (
          <button
            type="button"
            key={g.id}
            onClick={() => setGameId(g.id)}
            className={`rounded-2xl px-4 py-2 font-display font-bold ring-2 ${
              g.id === gameId ? "bg-ink text-paper ring-ink" : "ring-ink/15"
            }`}
          >
            {g.name}
            <span className="ml-2 text-xs font-medium opacity-60">
              {g.minPlayers === g.maxPlayers ? g.minPlayers : `${g.minPlayers}–${g.maxPlayers}`}p
            </span>
          </button>
        ))}
      </div>
      <Button
        disabled={!fits || conn !== "open"}
        onClick={() => send(isRematch ? { type: "rematch" } : { type: "start", gameId })}
      >
        {isRematch ? "Play again" : label}
      </Button>
      {def && !fits && (
        <p className="text-center text-sm text-ink/60">
          {def.name} needs{" "}
          {def.minPlayers === def.maxPlayers
            ? def.minPlayers
            : `${def.minPlayers}–${def.maxPlayers}`}{" "}
          players online ({connected} now).
        </p>
      )}
    </div>
  );
}

function Lobby({ state, me }: { state: StateMessage; me: string }) {
  return (
    <section className="flex flex-col gap-6">
      <p className="text-center text-ink/60">
        Share the code <strong className="font-mono text-ink">{state.room.code}</strong> so others
        can join.
      </p>
      <GamePicker state={state} me={me} label="Start game" />
    </section>
  );
}

function GameArea({ state, me }: { state: StateMessage; me: string }) {
  const send = useRoom((s) => s.send);
  const conn = useRoom((s) => s.conn);
  const Game = state.gameId ? gameComponents[state.gameId] : undefined;
  if (!Game || state.view === undefined) return <Centered>Unknown game</Centered>;

  return (
    <section className="flex flex-col gap-8">
      {state.room.status === "playing" && <AbsentPlayers state={state} me={me} />}
      <Game
        view={state.view}
        me={me}
        activePlayers={state.activePlayers ?? []}
        gamePlayers={state.gamePlayers ?? []}
        players={state.room.players}
        canAct={conn === "open"}
        sendAction={(action) => send({ type: "action", action })}
      />
      {state.room.status === "over" && <GamePicker state={state} me={me} label="Start game" />}
    </section>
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

function NamePrompt({ onDone }: { onDone(name: string): void }) {
  const [name, setName] = useState("");
  function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    saveName(name);
    onDone(name.trim());
  }
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center p-6">
      <form onSubmit={submit} className="flex flex-col gap-4">
        <h1 className="font-display text-3xl font-black">What's your name?</h1>
        <input
          className={inputClass}
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={24}
          autoComplete="nickname"
          // biome-ignore lint/a11y/noAutofocus: the only field on the screen.
          autoFocus
        />
        <Button type="submit" disabled={!name.trim()}>
          Join room
        </Button>
      </form>
    </main>
  );
}

function NotFound() {
  return (
    <Centered>
      <p className="font-display text-2xl font-bold">Room not found</p>
      <p className="text-ink/60">Check the code, or start a new room.</p>
      <Link to="/" className="underline">
        Back home
      </Link>
    </Centered>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
      {children}
    </div>
  );
}
