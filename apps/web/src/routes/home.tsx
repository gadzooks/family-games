import { getGame } from "@fg/games";
import type { BotLevelName, CreateRoomResponse } from "@fg/protocol";
import { parseRoomCode } from "@fg/protocol";
import { type CSSProperties, type FormEvent, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import { Choice, LevelPicker, PlaySheet } from "../components/play-sheet";
import { StreakChip } from "../components/streak-burst";
import { ThemeSwitch } from "../components/theme-switch";
import { Button, inputClass } from "../components/ui";
import { WhoIsPlaying } from "../components/who-is-playing";
import { GameArt, useLivelyArt } from "../games/art";
import { shownGames } from "../games/registry";
import { useOnline } from "../hooks/use-online";
import { fetchMe, signOut } from "../net/accounts";
import { LOCAL_ROOM } from "../net/local-room";
import { type PlayIntent, soloSeats } from "../play-intent";
import { countLabel } from "../player-counts";
import {
  forgetEverything,
  forgetLocalRoom,
  saveBotLevel,
  savedBotLevel,
  savedLastGame,
  savedLastRoom,
  savedLocalRoom,
  savedMe,
  savedName,
  saveName,
} from "../storage";

/** The game kept on this phone (net/local-room.ts), if one was started. */
function savedLocalGame(): string | null {
  const id = (savedLocalRoom() as { game?: { id?: unknown } } | null)?.game?.id;
  return typeof id === "string" ? id : null;
}

/** How long to wait for a new room before solo play falls back to this phone. */
const ROOM_TIMEOUT_MS = 8000;

/** Where each collage tile sits: a tilt, and a nudge so the grid looks tossed down. */
const TOSS = [
  { rotate: "-6deg", y: "0.5rem" },
  { rotate: "4deg", y: "-0.25rem" },
  { rotate: "3deg", y: "0rem" },
  { rotate: "-4deg", y: "0.4rem" },
  { rotate: "5deg", y: "-0.3rem" },
  { rotate: "-3deg", y: "0.2rem" },
];

export default function Home() {
  const navigate = useNavigate();
  /** Offline, only solo games (on this phone) can be played. */
  const online = useOnline();
  const [name, setName] = useState(savedName);
  /** The signed-in family profile on this device, or null for a guest. */
  const [me, setMe] = useState(savedMe);
  const [picking, setPicking] = useState(false);
  const [lastRoom, setLastRoom] = useState(savedLastRoom);
  const lastGame = getGame(savedLastGame() ?? "")?.name;
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The game whose tile was tapped: shows the "with computers / with family" sheet. */
  const [picked, setPicked] = useState<string | null>(null);

  const trimmed = name.trim();
  // The way back: to the last room, or offline to the game kept on this phone (wherever
  // else they've been since), since a server room can't be reached.
  const localGame = online ? null : savedLocalGame();
  const back = online
    ? lastRoom && { code: lastRoom, game: lastGame }
    : localGame && { code: LOCAL_ROOM, game: getGame(localGame)?.name };

  // Check the stored sign-in is still good (an admin PIN reset signs devices out).
  useEffect(() => {
    if (!savedMe()) return;
    fetchMe().then((fresh) => {
      // Only a refusal signs this phone out; offline, the stored sign-in stands.
      setMe(fresh ? { id: fresh.id, name: fresh.name } : savedMe());
      if (fresh) setName(fresh.name);
    });
  }, []);

  /** Solo play with no network: the room runs on this phone (net/local-room.ts). */
  function playHere(intent: PlayIntent) {
    saveName(trimmed);
    forgetLocalRoom(); // a new game, not the one kept from last time
    navigate(`/room/${LOCAL_ROOM}`, { state: intent });
  }

  async function create(intent?: PlayIntent) {
    if (!trimmed) return setError("Enter your name first");
    if (intent?.solo && !navigator.onLine) return playHere(intent);
    setBusy(true);
    setError(null);
    try {
      // A network that's up but going nowhere mustn't leave the buttons on "Creating…".
      const res = await fetch("/api/rooms", {
        method: "POST",
        signal: AbortSignal.timeout(ROOM_TIMEOUT_MS),
      });
      if (!res.ok) throw new Error();
      const { code } = (await res.json()) as CreateRoomResponse;
      saveName(trimmed);
      navigate(`/room/${code}`, { state: intent });
    } catch {
      setBusy(false);
      // The server can't be reached: computers can still play on this phone.
      if (intent?.solo) return playHere(intent);
      setError("Couldn't create a room. Check your connection and try again.");
    }
  }

  function join(e: FormEvent) {
    e.preventDefault();
    if (!trimmed) return setError("Enter your name first");
    const parsed = parseRoomCode(code);
    if (!parsed) return setError("Room codes are 4 letters, like KQRT");
    saveName(trimmed);
    navigate(`/room/${parsed}`);
  }

  function reset() {
    if (me) void signOut();
    forgetEverything();
    setMe(null);
    setName("");
    setLastRoom(null);
    setError(null);
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col gap-7 p-6 pt-3">
      <div className="-mb-6 flex justify-end">
        <ThemeSwitch />
      </div>
      <Collage onPick={setPicked} />

      <header className="text-center">
        <h1 className="font-display text-5xl font-black leading-none tracking-tight">
          Family <span className="text-berry">Games</span>
        </h1>
        <p className="mt-2 text-ink/60">Pune ↔ Seattle, one table.</p>
        <StreakChip />
      </header>

      {!online && (
        <p role="status" className="rounded-2xl bg-sun/30 px-4 py-3 text-center font-semibold">
          You're offline. Solo games against computers still work on this phone.
        </p>
      )}

      {back && (
        <Link
          to={`/room/${back.code}`}
          className="flex items-center justify-between gap-3 rounded-3xl bg-ink px-5 py-4 text-paper shadow-lg transition active:scale-[0.98]"
          data-last-room={back.code}
        >
          <span className="flex flex-col leading-tight">
            <span className="text-sm text-paper/60">
              {trimmed ? `Welcome back, ${trimmed}` : "Welcome back"}
              {back.game && back.code !== LOCAL_ROOM && ` · room ${back.code}`}
            </span>
            <span className="font-display text-xl font-black">
              {back.game ? `Back to ${back.game}` : `Back to room ${back.code}`}
            </span>
          </span>
          <span className="text-2xl" aria-hidden="true">
            ▶
          </span>
        </Link>
      )}

      {me ? (
        <div className="flex items-center justify-between gap-3 rounded-2xl bg-card px-4 py-3 ring-2 ring-ink/10">
          <span className="flex flex-col leading-tight">
            <span className="text-sm font-semibold uppercase tracking-wide text-ink/50">
              Playing as
            </span>
            <span className="font-display text-xl font-black" data-signed-in={me.id}>
              {me.name}
            </span>
          </span>
          {online && (
            <button
              type="button"
              onClick={() => setPicking(true)}
              className="text-sm font-semibold text-ink/60 underline underline-offset-4"
            >
              Not you?
            </button>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <Button variant="secondary" onClick={() => setPicking(true)} disabled={!online}>
            Who's playing? <span className="text-ink/50">(your scores)</span>
          </Button>
          <label className="flex flex-col gap-2">
            <span className="text-sm font-semibold uppercase tracking-wide text-ink/50">
              Your name
            </span>
            <input
              className={inputClass}
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={24}
              autoComplete="nickname"
              placeholder="Asha"
            />
          </label>
          <span className="text-xs text-ink/45">
            Just a name plays as a guest: your games won't count on the scores.
          </span>
        </div>
      )}

      {online && (
        <>
          <Button onClick={() => create()} disabled={busy}>
            {busy ? "Creating…" : "Create a room"}
          </Button>

          <form onSubmit={join} className="flex flex-col gap-2">
            <span className="text-sm font-semibold uppercase tracking-wide text-ink/50">
              Or join with a code
            </span>
            <div className="flex gap-2">
              <input
                className={`${inputClass} font-mono uppercase tracking-[0.3em]`}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                maxLength={4}
                autoCapitalize="characters"
                autoComplete="off"
                placeholder="KQRT"
                aria-label="Room code"
              />
              <Button type="submit" variant="secondary">
                Join
              </Button>
            </div>
          </form>
        </>
      )}

      {error && (
        <p role="alert" className="font-medium text-berry">
          {error}
        </p>
      )}

      {online && (
        <Link
          to="/scores"
          className="self-center font-display text-lg font-black text-ink/70 underline underline-offset-4"
        >
          🏆 Family scores
        </Link>
      )}

      {(name || lastRoom) && (
        <button
          type="button"
          onClick={reset}
          className="self-center text-sm font-semibold text-ink/40 underline underline-offset-4"
        >
          Reset — forget my name and rooms
        </button>
      )}

      {picking && (
        <WhoIsPlaying
          name={trimmed}
          onDone={(who) => {
            setMe({ id: who.id, name: who.name });
            setName(who.name);
            setError(null);
            setPicking(false);
          }}
          onClose={() => setPicking(false)}
        />
      )}

      {picked && (
        <HomeSheet
          gameId={picked}
          name={name}
          onName={setName}
          busy={busy}
          online={online}
          error={error}
          onPlay={(solo, level) => create({ gameId: picked, solo, ...(level ? { level } : {}) })}
          onClose={() => {
            setPicked(null);
            setError(null);
          }}
        />
      )}
    </main>
  );
}

/** The games, tossed on the table like photos: each tile tilted, popping in one by one. */
/** Card games first: the big tile goes to Badam Saat, the family favourite. */
const COLLAGE_ORDER = ["badamsaat", "fivethreetwo", "mendicot", "qwixx", "tictactoe"];

function Collage({ onPick }: { onPick(gameId: string): void }) {
  const rank = (id: string) => (COLLAGE_ORDER.indexOf(id) + 99) % 99;
  const list = [...shownGames].sort((a, b) => rank(a.id) - rank(b.id));
  // Pointing at a tile (or tabbing to it) brings its picture to life: cards shuffle, dice roll.
  const art = useLivelyArt();
  return (
    <section className="grid grid-cols-3 gap-2.5 px-1" aria-label="Games you can play">
      {list.map((g, i) => {
        const toss = TOSS[i % TOSS.length] as (typeof TOSS)[number];
        // The first tile spans two columns so the grid of 5 fills out.
        const wide = i === 0 && list.length % 3 === 2;
        return (
          <button
            type="button"
            key={g.id}
            onClick={() => onPick(g.id)}
            {...art.liven(g.id)}
            aria-label={`Play ${g.name}`}
            data-game-tile={g.id}
            className={`text-left transition active:scale-95 motion-safe:animate-tile-in ${wide ? "col-span-2" : ""}`}
            style={
              {
                rotate: toss.rotate,
                translate: `0 ${toss.y}`,
                animationDelay: `${i * 90}ms`,
              } as CSSProperties
            }
          >
            <div className="overflow-hidden rounded-2xl bg-card p-1 shadow-lg ring-1 ring-ink/10">
              <GameArt
                gameId={g.id}
                small={!wide}
                play={art.play(g.id)}
                className="h-24 rounded-xl"
              />
              <span className="block truncate px-1 pt-1 text-center font-display text-sm font-black">
                {g.name}
              </span>
            </div>
          </button>
        );
      })}
    </section>
  );
}

/**
 * The sheet after tapping a game: two ways to sit down, each showing who'll be at the table.
 * Solo play asks how good the computers should be, then starts a room with them.
 */
function HomeSheet({
  gameId,
  name,
  onName,
  busy,
  online,
  error,
  onPlay,
  onClose,
}: {
  gameId: string;
  name: string;
  onName(name: string): void;
  busy: boolean;
  /** Offline, only solo play: waiting for family needs a server room. */
  online: boolean;
  error: string | null;
  onPlay(solo: boolean, level?: BotLevelName): void;
  onClose(): void;
}) {
  // "Solo play" first asks how good the computers should be.
  const [askLevel, setAskLevel] = useState(false);
  const lastLevel = savedBotLevel();
  // Ask for a name only if there wasn't one when the sheet opened (so it doesn't vanish
  // after the first letter).
  const [askName] = useState(() => !name.trim());
  const def = getGame(gameId);
  if (!def) return null;
  const computers = soloSeats(def.id) - 1;
  const me = name.trim() || "You";
  return (
    <PlaySheet gameId={def.id} onClose={onClose}>
      <p className="text-xs font-bold uppercase tracking-[0.12em] text-ink/45">
        {countLabel(def)} players
      </p>

      {askName && (
        <input
          className={inputClass}
          value={name}
          onChange={(e) => onName(e.target.value)}
          maxLength={24}
          autoComplete="nickname"
          placeholder="Your name"
          aria-label="Your name for this game"
        />
      )}

      {askLevel ? (
        <LevelPicker
          last={lastLevel}
          busy={busy}
          onPick={(level) => {
            saveBotLevel(level);
            onPlay(true, level);
          }}
          onBack={() => setAskLevel(false)}
        />
      ) : (
        <>
          {def.bot && (
            <Choice
              primary
              title="Solo play"
              note={`${computers} computer${computers === 1 ? "" : "s"}, starts now`}
              seats={[me, ...Array<string>(computers).fill("🤖")]}
              disabled={busy}
              onClick={() => setAskLevel(true)}
            />
          )}
          {!def.bot && !online && (
            <p className="text-ink/60">
              This game needs the internet: there are no computers for it yet.
            </p>
          )}
          {online && (
            <Choice
              primary={!def.bot}
              title="Wait for family"
              note={def.bot ? "Share a code; add computers later" : "Share a room code"}
              seats={[me, ...Array<string>(def.minPlayers - 1).fill("")]}
              disabled={busy}
              onClick={() => onPlay(false)}
            />
          )}
        </>
      )}

      {error && (
        <p role="alert" className="font-medium text-berry">
          {error}
        </p>
      )}
    </PlaySheet>
  );
}
