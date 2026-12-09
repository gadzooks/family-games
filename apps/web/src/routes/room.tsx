import { getGame } from "@fg/games";
import {
  BOT_LEVELS,
  type BotLevelName,
  type PublicPlayer,
  parseRoomCode,
  type StateMessage,
} from "@fg/protocol";
import { type FormEvent, type MouseEvent, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { ChatPanel } from "../components/chat";
import { ConnectionBanner } from "../components/connection-banner";
import { GameIntro } from "../components/game-intro";
import { Choice, LevelPicker, PlaySheet } from "../components/play-sheet";
import { Reactions } from "../components/reactions";
import { RulesDialog } from "../components/rules-dialog";
import { SettingsDialog } from "../components/settings-dialog";
import { ShortcutsDialog } from "../components/shortcuts-dialog";
import { ErrorToast } from "../components/toast";
import { Button, inputClass } from "../components/ui";
import { UndoBar } from "../components/undo-bar";
import { GAME_BLURB, GameArt, useLivelyArt } from "../games/art";
import {
  gameComponents,
  gameOptions,
  gameRules,
  gameShortcuts,
  introKind,
  ownSeats,
  shownGames,
  startOptions,
  undoLabel,
} from "../games/registry";
import type { AnyGameComponent, GameProps } from "../games/types";
import { DOUBLE_TAP_MS } from "../hooks/use-double-tap";
import { ignoreKey, useGameKeys } from "../hooks/use-game-keys";
import { useQuickPlay } from "../hooks/use-quick-play";
import { useTurnCue } from "../hooks/use-turn-cue";
import { playNowSeats, readPlayIntent, soloSeats } from "../play-intent";
import { countFits, countLabel } from "../player-counts";
import {
  hasSeenRules,
  markRulesSeen,
  saveBotLevel,
  savedBotLevel,
  savedName,
  saveLastRoom,
  saveName,
  saveOptions,
  undoDelayMs,
} from "../storage";
import { useRoom } from "../store/room";

type Exists = "checking" | "yes" | "no";

export default function Room() {
  const code = parseRoomCode(useParams().code ?? "");
  const [name, setName] = useState(savedName);
  // `/room/CODE?watch` (or "Just watch" on the name screen) joins as a spectator.
  const [params] = useSearchParams();
  const [spectate, setSpectate] = useState(params.has("watch"));
  const [exists, setExists] = useState<Exists>("checking");

  useEffect(() => {
    if (!code) return;
    fetch(`/api/rooms/${code}`)
      .then((r) => setExists(r.ok ? "yes" : "no"))
      .catch(() => setExists("yes")); // offline? let the socket keep retrying
  }, [code]);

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
  return <Connected code={code} name={name} spectate={spectate} />;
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

/** Is `me` watching rather than seated? */
const isSpectator = (state: StateMessage, me: string) =>
  state.room.spectators.some((p) => p.id === me);

/** Can the client show this game from another player's seat? (Nothing hidden.) */
const canViewAs = (state: StateMessage) =>
  state.room.status !== "lobby" && !!getGame(state.gameId ?? "")?.openInformation;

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

  useTurnCue(!!me && state?.room.status === "playing" && (state.activePlayers ?? []).includes(me));

  // "How to play": opens by itself the first time this device sees a game being played,
  // and from the header's ? button (or the lobby link) any time after.
  const [rulesFor, setRulesFor] = useState<string | null>(null);
  const playingId = state && state.room.status !== "lobby" ? state.gameId : undefined;
  useEffect(() => {
    if (playingId && gameRules[playingId] && !hasSeenRules(playingId)) setRulesFor(playingId);
  }, [playingId]);
  const closeRules = () => {
    if (rulesFor) markRulesSeen(rulesFor);
    setRulesFor(null);
  };
  const rulesSteps = rulesFor ? gameRules[rulesFor] : undefined;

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
        onHelp={playingId && gameRules[playingId] ? () => setRulesFor(playingId) : undefined}
        onShortcuts={() => setShortcuts(true)}
      />
      {!state || !me ? (
        <Centered>Joining…</Centered>
      ) : (
        <>
          <ViewingBanner state={state} me={me} />
          {!(state.room.status === "playing" && ownSeats.has(state.gameId ?? "")) && (
            <Players state={state} me={me} />
          )}
          {state.room.status === "lobby" ? (
            <Lobby state={state} me={me} onRules={setRulesFor} />
          ) : (
            <GameArea state={state} me={me} />
          )}
        </>
      )}
      {state && me && (
        <ChatPanel players={[...state.room.players, ...state.room.spectators]} me={me} />
      )}
      {state && me && (
        <Reactions players={[...state.room.players, ...state.room.spectators]} me={me} />
      )}
      <ErrorToast />
      {state && (
        <GameIntro
          status={state.room.status}
          seq={state.seq}
          gameName={getGame(state.gameId ?? "")?.name ?? ""}
          kind={introKind[state.gameId ?? ""] ?? "board"}
        />
      )}
      {shortcuts && (
        <ShortcutsDialog
          gameName={playingId ? getGame(playingId)?.name : undefined}
          extra={playingId ? gameShortcuts[playingId] : undefined}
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

function RoomHeader({
  code,
  onHelp,
  onShortcuts,
}: {
  code: string;
  onHelp?: () => void;
  onShortcuts(): void;
}) {
  const conn = useRoom((s) => s.conn);
  const [copied, setCopied] = useState(false);
  const [settings, setSettings] = useState(false);
  // Only devices with a mouse (so, likely a keyboard) get a shortcuts button.
  const [hasMouse] = useState(
    () => typeof matchMedia !== "undefined" && matchMedia("(pointer: fine)").matches,
  );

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
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setSettings(true)}
          className="flex size-9 items-center justify-center rounded-full bg-white text-lg ring-2 ring-ink/10"
          title="Settings"
          aria-label="Settings"
        >
          ⚙
        </button>
        {settings && (
          <SettingsDialog
            onClose={() => setSettings(false)}
            onShortcuts={() => {
              setSettings(false);
              onShortcuts();
            }}
          />
        )}
        {hasMouse && (
          <button
            type="button"
            onClick={onShortcuts}
            className="flex size-9 items-center justify-center rounded-full bg-white text-lg ring-2 ring-ink/10"
            title="Keyboard shortcuts (H)"
            aria-label="Keyboard shortcuts"
          >
            ⌨
          </button>
        )}
        {onHelp && (
          <button
            type="button"
            onClick={onHelp}
            className="flex size-9 items-center justify-center rounded-full bg-white font-display text-lg font-black ring-2 ring-ink/10"
            title="How to play"
            aria-label="How to play"
          >
            ?
          </button>
        )}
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
      </div>
    </header>
  );
}

function Players({ state, me }: { state: StateMessage; me: string }) {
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

/**
 * Which seat the game area shows: the chosen perspective, else our own seat. A spectator
 * who hasn't picked anyone follows whoever the game is waiting on (or the first seat).
 */
function shownSeat(state: StateMessage, me: string, perspective: string | null): string {
  if (perspective && canViewAs(state)) return perspective;
  if (!isSpectator(state, me) || !canViewAs(state)) return me;
  return state.activePlayers?.[0] ?? state.gamePlayers?.[0] ?? me;
}

/** Always-visible reminder that what you see isn't your own, playable screen. */
function ViewingBanner({ state, me }: { state: StateMessage; me: string }) {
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

function GamePicker({ state, me, label }: { state: StateMessage; me: string; label: string }) {
  const send = useRoom((s) => s.send);
  const conn = useRoom((s) => s.conn);
  const isHost = state.room.hostId === me;
  const connected = state.room.players.filter((p) => p.connected).length; // bots count
  const hasBots = state.room.players.some((p) => p.bot);
  const options = shownGames;
  // The game picked on the home page, if any; else one that can seat the computers.
  const picked = readPlayIntent(useLocation().state)?.gameId;
  const [gameId, setGameId] = useState<string>(
    state.gameId ?? picked ?? (hasBots ? options.find((g) => g.bot) : options[0])?.id ?? "",
  );
  const def = getGame(gameId);
  // Adding a computer switches the pick to a game that can seat it, so "is the table
  // full?" is asked of that game, not of one (like tic-tac-toe) that can't seat bots.
  const botGame = def?.bot ? def : options.find((g) => g.bot);
  const onAddBot = () => {
    if (!def?.bot && botGame) setGameId(botGame.id);
  };
  // Tapping a game opens the sheet: play now (with computers if needed) or wait for family.
  const [sheetOpen, setSheetOpen] = useState(false);
  const over = state.room.status === "over";
  // As on the home page: pointing at a game brings its picture to life.
  const art = useLivelyArt();
  // "Play now" that needed computers: start once the server shows them all seated.
  const [pending, setPending] = useState<{ gameId: string; seats: number } | null>(null);
  useEffect(() => {
    if (!pending || connected < pending.seats) return;
    setPending(null);
    send({ type: "start", gameId: pending.gameId, options: startOptions(pending.gameId) });
  }, [pending, connected, send]);

  if (!isHost) {
    const host = state.room.players.find((p) => p.id === state.room.hostId)?.name ?? "the host";
    const what = state.room.status === "lobby" ? "a game" : "the next game";
    return (
      <div className="flex flex-col gap-1 text-center text-ink/60">
        <p>
          Waiting for {host} to start {what}…
        </p>
        {hasBots && (
          <p className="text-sm">
            🤖 Computers play on <strong>{levelLabel[state.room.botLevel]}</strong>
          </p>
        )}
      </div>
    );
  }

  const botsOk = !hasBots || !!def?.bot;
  const fits = def && botsOk && countFits(def, connected);
  // After a game, choosing the same game is a rematch (next player goes first).
  const isRematch = over && gameId === state.gameId;
  const startIt = () =>
    send(
      isRematch ? { type: "rematch" } : { type: "start", gameId, options: startOptions(gameId) },
    );
  const why =
    def && !botsOk
      ? `${def.name} can't be played with computers. Remove them (✕) to play.`
      : def && !fits
        ? `${def.name} needs ${countLabel(def)} players online (${connected} now).`
        : undefined;
  // Play now: the seats the game gets, the rest filled with computers (null: it can't).
  const seats = botsOk ? playNowSeats(gameId, connected) : null;
  const playNow = (level?: BotLevelName) => {
    setSheetOpen(false);
    if (seats === null) return;
    if (seats === connected) return startIt();
    if (level && level !== state.room.botLevel) send({ type: "setBotLevel", level });
    for (let i = connected; i < seats; i++) send({ type: "addBot" });
    setPending({ gameId, seats });
  };
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-3">
        {options.map((g) => {
          const chosen = g.id === gameId;
          const count = countLabel(g);
          return (
            // The name comes first in the DOM so the button's accessible name starts with it.
            <button
              type="button"
              key={g.id}
              aria-pressed={chosen}
              onClick={() => {
                setGameId(g.id);
                setSheetOpen(true);
              }}
              {...art.liven(g.id)}
              className={`relative flex flex-col-reverse overflow-hidden rounded-2xl bg-white text-left shadow-sm transition active:scale-[0.97] ${
                chosen ? "-translate-y-0.5 shadow-lg ring-4 ring-ink" : "ring-2 ring-ink/10"
              }`}
              data-game-panel={g.id}
            >
              <span className="flex flex-col px-3 pt-1.5 pb-2 leading-tight">
                <span className="flex items-baseline justify-between gap-1">
                  <span className="truncate font-display text-lg font-black">{g.name}</span>
                  <span className="shrink-0 text-xs font-semibold text-ink/50">{count}p</span>
                </span>
                <span className="truncate text-xs text-ink/60">{GAME_BLURB[g.id]}</span>
              </span>
              <GameArt gameId={g.id} play={art.play(g.id)} className="h-24" />
              {chosen && (
                <span
                  aria-hidden="true"
                  className="absolute top-2 right-2 flex size-7 items-center justify-center rounded-full bg-ink font-black text-paper shadow motion-safe:animate-banner-pop"
                >
                  ✓
                </span>
              )}
            </button>
          );
        })}
      </div>
      {/* Unmounted while the sheet shows its own copy, so it re-reads the saved choices. */}
      {!isRematch && !sheetOpen && <HouseRules gameId={gameId} players={connected} />}
      <Computers
        state={state}
        onAdd={onAddBot}
        full={!!botGame && connected >= botGame.maxPlayers}
      />
      <Button disabled={!fits || conn !== "open"} onClick={startIt}>
        {isRematch ? "Play again" : label}
      </Button>
      {why && <p className="text-center text-sm text-ink/60">{why}</p>}
      {sheetOpen && def && (
        <RoomSheet
          state={state}
          me={me}
          gameId={gameId}
          rematch={isRematch}
          seats={seats}
          why={why}
          online={conn === "open"}
          onPlayNow={playNow}
          onRematch={() => {
            setSheetOpen(false);
            startIt();
          }}
          onClose={() => setSheetOpen(false)}
        />
      )}
    </div>
  );
}

/**
 * The sheet when the host taps a game in the room, like the home page's: "Play now" seats
 * computers in any empty places the game needs (asking how good they should be) and
 * starts; "Wait for family" just picks the game. Tapping the game that just ended offers
 * a rematch instead.
 */
function RoomSheet({
  state,
  me,
  gameId,
  rematch,
  seats,
  why,
  online,
  onPlayNow,
  onRematch,
  onClose,
}: {
  state: StateMessage;
  me: string;
  gameId: string;
  rematch: boolean;
  /** Seats for Play now (see `playNowSeats`), or null when it can't start. */
  seats: number | null;
  /** Why the game can't start with the people here, if it can't. */
  why?: string;
  online: boolean;
  onPlayNow(level?: BotLevelName): void;
  onRematch(): void;
  onClose(): void;
}) {
  const [askLevel, setAskLevel] = useState(false);
  const def = getGame(gameId);
  if (!def) return null;
  // Who's here, you first: an initial per person, 🤖 per computer already seated.
  const here = state.room.players.filter((p) => p.connected);
  const table = [...here.filter((p) => p.id === me), ...here.filter((p) => p.id !== me)].map((p) =>
    p.bot ? "🤖" : p.name,
  );
  const computers = seats === null ? 0 : seats - here.length;
  const waiting = Math.max(0, def.minPlayers - here.length);
  return (
    <PlaySheet gameId={gameId} onClose={onClose}>
      <p className="text-xs font-bold uppercase tracking-[0.12em] text-ink/45">
        {countLabel(def)} players
      </p>
      {rematch ? (
        <Choice
          primary
          title="Play again"
          note="Same table; the next player goes first"
          seats={table}
          disabled={!online || !!why}
          onClick={onRematch}
        />
      ) : askLevel ? (
        <LevelPicker
          last={savedBotLevel()}
          busy={!online}
          onPick={(level) => {
            saveBotLevel(level);
            onPlayNow(level);
          }}
          onBack={() => setAskLevel(false)}
        />
      ) : (
        <>
          <HouseRules gameId={gameId} players={seats ?? here.length} />
          <Choice
            primary
            title="Play now"
            note={
              computers > 0
                ? `${computers} computer${computers === 1 ? "" : "s"} join, starts now`
                : "Everyone here plays, starts now"
            }
            seats={[...table, ...Array<string>(computers).fill("🤖")]}
            disabled={!online || seats === null}
            onClick={() => (computers > 0 ? setAskLevel(true) : onPlayNow())}
          />
          <Choice
            title="Wait for family"
            note={`Share the code ${state.room.code}; start when they're here`}
            seats={[...table, ...Array<string>(waiting).fill("")]}
            disabled={false}
            onClick={onClose}
          />
        </>
      )}
      {seats === null && why && !askLevel && <p className="text-sm text-ink/60">{why}</p>}
    </PlaySheet>
  );
}

/** The chosen game's house rules, as switches. The choice is remembered for next time. */
function HouseRules({ gameId, players }: { gameId: string; players: number }) {
  const known = gameOptions[gameId];
  const [values, setValues] = useState(() => startOptions(gameId) ?? {});
  // Picking another game shows (and keeps) that game's own choices.
  useEffect(() => setValues(startOptions(gameId) ?? {}), [gameId]);
  const shown = known?.options.filter((o) => o.players === undefined || o.players === players);
  if (!shown?.length) return null;
  const flip = (key: string) => {
    const next = { ...values, [key]: !values[key] };
    setValues(next);
    saveOptions(gameId, next);
  };
  return (
    <fieldset className="flex flex-col gap-1 rounded-2xl bg-white/70 p-3 ring-2 ring-ink/10">
      <legend className="px-1 text-sm font-semibold uppercase tracking-wide text-ink/50">
        House rules
      </legend>
      {shown.map((o) => (
        <label key={o.key} className="flex cursor-pointer items-center justify-between gap-3 py-1">
          <span className="flex flex-col leading-tight">
            <span className="font-bold">{o.label}</span>
            <span className="text-xs text-ink/60">{o.note}</span>
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={!!values[o.key]}
            aria-label={o.label}
            onClick={() => flip(o.key)}
            className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${
              values[o.key] ? "bg-leaf" : "bg-ink/20"
            }`}
          >
            <span
              className={`absolute top-1 left-1 size-5 rounded-full bg-paper shadow transition-transform ${
                values[o.key] ? "translate-x-5" : ""
              }`}
            />
          </button>
        </label>
      ))}
    </fieldset>
  );
}

const levelLabel: Record<BotLevelName, string> = {
  easy: "Easy",
  medium: "Medium",
  hard: "Hard",
};

/** Host controls for computer players: add one, and pick how well they all play. */
function Computers({
  state,
  onAdd,
  full,
}: {
  state: StateMessage;
  onAdd(): void;
  /** Every seat of the chosen game is taken: no more computers. */
  full: boolean;
}) {
  const send = useRoom((s) => s.send);
  const conn = useRoom((s) => s.conn);
  const hasBots = state.room.players.some((p) => p.bot);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        disabled={conn !== "open" || full}
        title={full ? "Every seat for this game is taken" : undefined}
        onClick={() => {
          send({ type: "addBot" });
          onAdd();
        }}
        className="rounded-2xl px-3 py-1.5 text-sm font-semibold ring-2 ring-ink/15 disabled:opacity-50"
      >
        🤖 Add computer
      </button>
      {hasBots && (
        // biome-ignore lint/a11y/useSemanticElements: a segmented control, not a form fieldset.
        <div
          role="group"
          aria-label="Computer difficulty"
          className="flex rounded-2xl ring-2 ring-ink/15"
        >
          {BOT_LEVELS.map((lvl) => (
            <button
              type="button"
              key={lvl}
              aria-pressed={state.room.botLevel === lvl}
              disabled={conn !== "open"}
              onClick={() => send({ type: "setBotLevel", level: lvl })}
              className={`px-3 py-1.5 text-sm font-semibold first:rounded-l-2xl last:rounded-r-2xl ${
                state.room.botLevel === lvl ? "bg-ink text-paper" : "text-ink/70"
              }`}
            >
              {levelLabel[lvl]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Lobby({
  state,
  me,
  onRules,
}: {
  state: StateMessage;
  me: string;
  onRules(gameId: string): void;
}) {
  return (
    <section className="flex flex-col gap-6">
      <p className="text-center text-ink/60">
        Share the code <strong className="font-mono text-ink">{state.room.code}</strong> so others
        can join.
      </p>
      <GamePicker state={state} me={me} label="Start game" />
      <div className="flex flex-col items-center gap-2">
        <span className="text-sm font-semibold uppercase tracking-wide text-ink/50">
          How to play
        </span>
        <div className="flex flex-wrap justify-center gap-2">
          {shownGames
            .filter((g) => gameRules[g.id])
            .map((g) => (
              <button
                type="button"
                key={g.id}
                onClick={() => onRules(g.id)}
                aria-label={`How to play ${g.name}`}
                className="rounded-full bg-white px-3 py-1.5 text-sm font-bold ring-2 ring-ink/10 active:scale-95"
              >
                {g.name} ?
              </button>
            ))}
        </div>
      </div>
    </section>
  );
}

function GameArea({ state, me }: { state: StateMessage; me: string }) {
  const send = useRoom((s) => s.send);
  const conn = useRoom((s) => s.conn);
  const perspective = useRoom((s) => s.perspective);
  const Game = state.gameId ? gameComponents[state.gameId] : undefined;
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

type Pending = { id: number; action: unknown; label: string; ms: number; at: number };
let pendingId = 0;

/**
 * The game board, with moves held back for a moment so they can be undone. The server
 * decides everything, so "undo" can't take a move back once it's sent: instead an undoable
 * move (see `undoLabel`) waits here with an Undo bar, and only goes out when the bar runs
 * out or is dismissed. Leaving the page sends a waiting move rather than losing it.
 */
function UndoableGame({
  gameId,
  Game,
  send,
  canAct,
  ...props
}: Omit<GameProps, "canAct" | "sendAction" | "quickPlay"> & {
  gameId: string;
  Game: AnyGameComponent;
  canAct: boolean;
  send(action: unknown): void;
}) {
  const [pending, setPending] = useState<Pending | null>(null);
  const roomSend = useRoom((s) => s.send);
  const quickPlay = useQuickPlay() && !props.readOnly;
  // Refs so the timer and the unmount cleanup always see the latest move and socket.
  const latest = useRef({ pending, send });
  latest.current = { pending, send };
  const flush = useRef(() => {
    const p = latest.current.pending;
    if (!p) return;
    latest.current.pending = null;
    setPending(null);
    latest.current.send(p.action);
  }).current;

  useEffect(() => {
    if (!pending) return;
    const t = setTimeout(flush, pending.ms);
    return () => clearTimeout(t);
  }, [pending, flush]);
  // Unmounting (leaving the room, the game ending) sends a move that was still waiting.
  useEffect(() => flush, [flush]);

  const sendAction = (action: unknown, opts?: { forced?: boolean }) => {
    const label = undoLabel[gameId]?.(action as { type: string });
    const ms = undoDelayMs();
    // Nothing to undo when it was the only move there was.
    if (!label || ms === 0 || opts?.forced) return send(action);
    const next = { id: ++pendingId, action, label, ms, at: performance.now() };
    // Update the ref now, not on the next render, so a very quick third tap sees it.
    latest.current.pending = next;
    setPending(next);
  };

  // Triple tap: a double tap just queued this move; one more quick tap sends it now. That
  // tap's own click is swallowed: until the server replies, the board still looks as it
  // did, so the click would otherwise queue (or select) the same move all over again.
  const swallowClick = useRef(false);
  const onPointerDownCapture = () => {
    swallowClick.current = false; // a leftover from a tap that never clicked
    const p = latest.current.pending;
    if (p && performance.now() - p.at <= DOUBLE_TAP_MS) {
      swallowClick.current = true;
      flush();
    }
  };
  const onClickCapture = (e: MouseEvent) => {
    if (!swallowClick.current) return;
    swallowClick.current = false;
    e.stopPropagation();
    e.preventDefault();
  };

  // Space: send a waiting move now, and (if playing alone) wake the computers up.
  // U or Esc: take a waiting move back.
  useGameKeys(
    {
      " ": () => {
        flush();
        roomSend({ type: "hurry" });
      },
      u: () => setPending(null),
      escape: () => setPending(null),
    },
    true,
  );

  return (
    <>
      {/* Capture phase: sees the third tap even though the game ignores taps while a
          move waits (canAct is false then). */}
      <div
        className="contents"
        onPointerDownCapture={onPointerDownCapture}
        onClickCapture={onClickCapture}
      >
        <Game
          {...props}
          canAct={canAct && !pending}
          sendAction={sendAction}
          quickPlay={quickPlay}
        />
      </div>
      {pending && (
        <UndoBar
          id={pending.id}
          label={pending.label}
          ms={pending.ms}
          onUndo={() => setPending(null)}
          onSendNow={flush}
        />
      )}
    </>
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

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
      {children}
    </div>
  );
}
