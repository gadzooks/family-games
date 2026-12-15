// The lobby: pick a game, house rules, computer players, and start or rematch.

import { getGame } from "@fg/games";
import type { BotLevelName, StateMessage } from "@fg/protocol";
import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { BotLevelControl, levelLabel } from "../../components/bot-level";
import { Choice, LevelPicker, PlaySheet } from "../../components/play-sheet";
import { Button } from "../../components/ui";
import { GameArt, useLivelyArt } from "../../games/art";
import { gameUi, shownGames, startOptions } from "../../games/registry";
import { useOnline } from "../../hooks/use-online";
import { LOCAL_ROOM } from "../../net/local-room";
import { type PlayIntent, playNowSeats, readPlayIntent, soloSeats } from "../../play-intent";
import { countFits, countLabel } from "../../player-counts";
import { forgetLocalRoom, saveBotLevel, savedBotLevel, saveOptions } from "../../storage";
import { useRoom } from "../../store/room";

/** How long the server must be out of reach before a room offers to play on the phone. */
export const OFFLINE_OFFER_MS = 5000;

/**
 * Whether the server is out of reach for longer than a passing reconnect: at once when the
 * phone knows it has no network, else after `OFFLINE_OFFER_MS` without a connection.
 */
function useServerGone(open: boolean): boolean {
  const online = useOnline();
  const [long, setLong] = useState(false);
  useEffect(() => {
    setLong(false);
    if (open) return;
    const t = setTimeout(() => setLong(true), OFFLINE_OFFER_MS);
    return () => clearTimeout(t);
  }, [open]);
  return !open && (!online || long);
}

export function GamePicker({
  state,
  me,
  label,
}: {
  state: StateMessage;
  me: string;
  label: string;
}) {
  const send = useRoom((s) => s.send);
  const conn = useRoom((s) => s.conn);
  const navigate = useNavigate();
  const serverGone = useServerGone(conn === "open");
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
                <span className="truncate text-xs text-ink/60">{gameUi(g.id)?.blurb}</span>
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
          // The server can't be reached: the same solo game can still be played on this
          // phone (net/local-room.ts), as from the home page.
          onPlayHere={
            serverGone && state.room.code !== LOCAL_ROOM && def.bot
              ? (level) => {
                  forgetLocalRoom();
                  const intent: PlayIntent = { gameId, solo: true, level };
                  navigate(`/room/${LOCAL_ROOM}`, { state: intent });
                }
              : undefined
          }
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
  onPlayHere,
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
  /** No connection to the server: start this game against computers on the phone instead. */
  onPlayHere?: ((level: BotLevelName) => void) | undefined;
  onRematch(): void;
  onClose(): void;
}) {
  // Which choice asked for the computers' level: the server's Play now, or this phone's.
  const [askLevel, setAskLevel] = useState<false | "server" | "phone">(false);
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
          busy={askLevel === "phone" ? !onPlayHere : !online}
          onPick={(level) => {
            saveBotLevel(level);
            if (askLevel === "phone") onPlayHere?.(level);
            else onPlayNow(level);
          }}
          onBack={() => setAskLevel(false)}
        />
      ) : onPlayHere ? (
        <Choice
          primary
          title="Solo play on this phone"
          note="No connection: the computers play on your phone"
          seats={[table[0] ?? "You", ...Array<string>(soloSeats(gameId) - 1).fill("🤖")]}
          disabled={false}
          onClick={() => setAskLevel("phone")}
        />
      ) : (
        <>
          <HouseRules gameId={gameId} players={seats ?? here.length} />
          <Choice
            primary
            // Alone it's a solo game against computers; with family here it seats everyone.
            title={here.some((p) => !p.bot && p.id !== me) ? "Play now" : "Solo play"}
            note={
              computers > 0
                ? `${computers} computer${computers === 1 ? "" : "s"} join, starts now`
                : "Everyone here plays, starts now"
            }
            seats={[...table, ...Array<string>(computers).fill("🤖")]}
            disabled={!online || seats === null}
            onClick={() => (computers > 0 ? setAskLevel("server") : onPlayNow())}
          />
          {state.room.code !== LOCAL_ROOM && (
            <Choice
              title="Wait for family"
              note={`Share the code ${state.room.code}; start when they're here`}
              seats={[...table, ...Array<string>(waiting).fill("")]}
              disabled={false}
              onClick={onClose}
            />
          )}
        </>
      )}
      {seats === null && why && !askLevel && <p className="text-sm text-ink/60">{why}</p>}
    </PlaySheet>
  );
}

/** The chosen game's house rules, as switches. The choice is remembered for next time. */
function HouseRules({ gameId, players }: { gameId: string; players: number }) {
  const known = gameUi(gameId)?.options;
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
        <BotLevelControl
          level={state.room.botLevel}
          disabled={conn !== "open"}
          onPick={(level) => send({ type: "setBotLevel", level })}
        />
      )}
    </div>
  );
}

export function Lobby({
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
      {state.room.code === LOCAL_ROOM ? (
        <p className="text-center text-ink/60">Playing on this phone, with computers.</p>
      ) : (
        <p className="text-center text-ink/60">
          Share the code <strong className="font-mono text-ink">{state.room.code}</strong> so others
          can join.
        </p>
      )}
      <GamePicker state={state} me={me} label="Start game" />
      <div className="flex flex-col items-center gap-2">
        <span className="text-sm font-semibold uppercase tracking-wide text-ink/50">
          How to play
        </span>
        <div className="flex flex-wrap justify-center gap-2">
          {shownGames
            .filter((g) => gameUi(g.id)?.rules)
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
