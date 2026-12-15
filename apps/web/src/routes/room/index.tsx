// The room screen (/r/:code): asks for a name, connects, and lays out the header, players,
// lobby or game, chat and dialogs. The pieces live in the other files of this folder.

import { getGame } from "@fg/games";
import { parseRoomCode, type StateMessage } from "@fg/protocol";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { ChatPanel } from "../../components/chat";
import { ConnectionBanner } from "../../components/connection-banner";
import { GameIntro } from "../../components/game-intro";
import { Reactions } from "../../components/reactions";
import { RulesDialog } from "../../components/rules-dialog";
import { ShortcutsDialog } from "../../components/shortcuts-dialog";
import { SoloMenu } from "../../components/solo-menu";
import { StreakBurst } from "../../components/streak-burst";
import { ErrorToast } from "../../components/toast";
import { Button, inputClass } from "../../components/ui";
import { gameUi, startOptions } from "../../games/registry";
import { ignoreKey } from "../../hooks/use-game-keys";
import { useStreak } from "../../hooks/use-streak";
import { useTurnCue } from "../../hooks/use-turn-cue";
import { LOCAL_ROOM } from "../../net/local-room";
import { readPlayIntent, soloSeats } from "../../play-intent";
import { hasSeenRules, markRulesSeen, savedName, saveLastRoom, saveName } from "../../storage";
import { useRoom } from "../../store/room";
import { GameArea } from "./game-area";
import { Lobby } from "./game-picker";
import { RoomHeader } from "./header";
import { Players, ViewingBanner } from "./players";
import { SaveScores } from "./save-scores";
import { Centered } from "./shared";

type Exists = "checking" | "yes" | "no";

export default function Room() {
  const raw = useParams().code ?? "";
  // The solo room kept on this phone (no server) has a code no server room can have.
  const local = raw === LOCAL_ROOM;
  const code = local ? LOCAL_ROOM : parseRoomCode(raw);
  const [name, setName] = useState(savedName);
  // `/room/CODE?watch` (or "Just watch" on the name screen) joins as a spectator.
  const [params] = useSearchParams();
  const [spectate, setSpectate] = useState(params.has("watch"));
  const [exists, setExists] = useState<Exists>("checking");

  useEffect(() => {
    if (!code) return;
    if (local) return setExists("yes");
    fetch(`/api/rooms/${code}`)
      .then((r) => setExists(r.ok ? "yes" : "no"))
      .catch(() => setExists("yes")); // offline? let the socket keep retrying
  }, [code, local]);

  if (!code || exists === "no") return <NotFound />;
  if (!name) {
    return (
      <NamePrompt
        onDone={(n, watch) => {
          setSpectate(watch);
          setName(n);
        }}
      />
    );
  }
  if (exists === "checking") return <Centered>Finding room…</Centered>;
  // Keyed by the code, so going to another room (say, on to this phone's own) starts afresh,
  // with no hook remembering what it did in the last one.
  return <Connected key={code} code={code} name={name} spectate={spectate} />;
}

/**
 * "Play now with computers" from the home page: once we're the host of the fresh room,
 * seat enough computers and start the game. Runs once; the intent is then dropped from
 * the history entry so Back or a reload lands in a normal lobby.
 */
function useSoloStart(state: StateMessage | null, me: string | null) {
  const location = useLocation();
  const navigate = useNavigate();
  const send = useRoom((s) => s.send);
  const conn = useRoom((s) => s.conn);
  const intent = readPlayIntent(location.state);
  const botsSent = useRef(false);
  useEffect(() => {
    if (!intent?.solo || !state || !me || conn !== "open") return;
    if (state.room.hostId !== me || state.room.status !== "lobby") return;
    const target = soloSeats(intent.gameId);
    const seated = state.room.players.length;
    if (!botsSent.current) {
      botsSent.current = true;
      // The level picked on the home page, before the computers sit down.
      if (intent.level && intent.level !== state.room.botLevel) {
        send({ type: "setBotLevel", level: intent.level });
      }
      for (let i = seated; i < target; i++) send({ type: "addBot" });
      if (seated < target) return; // start once the server shows them seated
    }
    if (seated >= target) {
      send({ type: "start", gameId: intent.gameId, options: startOptions(intent.gameId) });
      navigate(location.pathname, { replace: true, state: { gameId: intent.gameId } });
    }
  }, [intent, state, me, conn, send, navigate, location.pathname]);
}

function Connected({ code, name, spectate }: { code: string; name: string; spectate: boolean }) {
  const { connect, disconnect, state, me, joinError } = useRoom();

  useEffect(() => {
    connect(code, name, spectate);
    return disconnect;
  }, [code, name, spectate, connect, disconnect]);

  // Once we're in, remember the room so the home page can offer a way back.
  const gameId = state?.gameId;
  useEffect(() => {
    if (me) saveLastRoom(code, gameId);
  }, [me, code, gameId]);

  useSoloStart(state, me);
  const [streak, clearStreak] = useStreak(state, me);

  useTurnCue(!!me && state?.room.status === "playing" && (state.activePlayers ?? []).includes(me));

  // "How to play": opens by itself the first time this device sees a game being played,
  // and from the header's ? button (or the lobby link) any time after.
  const [rulesFor, setRulesFor] = useState<string | null>(null);
  const playingId = state && state.room.status !== "lobby" ? state.gameId : undefined;
  useEffect(() => {
    if (playingId && gameUi(playingId)?.rules && !hasSeenRules(playingId)) setRulesFor(playingId);
  }, [playingId]);
  const closeRules = () => {
    if (rulesFor) markRulesSeen(rulesFor);
    setRulesFor(null);
  };
  const rulesSteps = gameUi(rulesFor)?.rules;

  // Keyboard shortcuts: H (or ?) shows them, from anywhere in the room.
  const [shortcuts, setShortcuts] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (ignoreKey(e) || (e.key !== "h" && e.key !== "H" && e.key !== "?")) return;
      e.preventDefault();
      setShortcuts(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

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
    // overflow-x-clip: the hand's outer cards (and their badges) fan into the side padding and
    // can poke past the screen edge; a phone would then zoom the whole page out a little.
    // (clip, unlike hidden, isn't a scroll container, so sticky banners still stick.)
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-6 overflow-x-clip p-4 pb-24">
      <ConnectionBanner />
      <RoomHeader
        code={code}
        onHelp={playingId && gameUi(playingId)?.rules ? () => setRulesFor(playingId) : undefined}
        onShortcuts={() => setShortcuts(true)}
        solo={state && me ? <SoloMenu state={state} me={me} /> : null}
      />
      {/* The room on this phone keeps no scores (yet), so it doesn't offer to save them. */}
      {state && me && code !== LOCAL_ROOM && <SaveScores state={state} me={me} name={name} />}
      {!state || !me ? (
        <Centered>Joining…</Centered>
      ) : (
        <>
          <ViewingBanner state={state} me={me} />
          {!(state.room.status === "playing" && gameUi(state.gameId)?.ownSeats) && (
            <Players state={state} me={me} />
          )}
          {state.room.status === "lobby" ? (
            <Lobby state={state} me={me} onRules={setRulesFor} />
          ) : (
            <GameArea state={state} me={me} />
          )}
        </>
      )}
      {state && me && code !== LOCAL_ROOM && (
        <ChatPanel players={[...state.room.players, ...state.room.spectators]} me={me} />
      )}
      {state && me && (
        <Reactions players={[...state.room.players, ...state.room.spectators]} me={me} />
      )}
      <ErrorToast />
      {streak && <StreakBurst event={streak} onDone={clearStreak} />}
      {state && (
        <GameIntro
          status={state.room.status}
          seq={state.seq}
          gameName={getGame(state.gameId ?? "")?.name ?? ""}
          kind={gameUi(state.gameId)?.introKind ?? "board"}
        />
      )}
      {shortcuts && (
        <ShortcutsDialog
          gameName={playingId ? getGame(playingId)?.name : undefined}
          extra={playingId ? Object.values(gameUi(playingId)?.shortcuts ?? {}) : undefined}
          onClose={() => setShortcuts(false)}
        />
      )}
      {rulesFor && rulesSteps && (
        <RulesDialog
          gameName={getGame(rulesFor)?.name ?? rulesFor}
          steps={rulesSteps}
          onClose={closeRules}
        />
      )}
    </main>
  );
}

function NamePrompt({ onDone }: { onDone(name: string, watch: boolean): void }) {
  const [name, setName] = useState("");
  function finish(watch: boolean) {
    if (!name.trim()) return;
    saveName(name);
    onDone(name.trim(), watch);
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    finish(false);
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
        <Button
          type="button"
          variant="secondary"
          disabled={!name.trim()}
          onClick={() => finish(true)}
        >
          👀 Just watch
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
