// Room logic, independent of Durable Objects and WebSockets so it can be unit-tested
// in plain Node. Two thin wrappers run it: the server's GameRoom DO
// (apps/server/src/game-room.ts) and, for solo play offline, the phone's LocalRoom
// (apps/web/src/net/local-room.ts).
//
// Every function takes the current RoomState and returns either a *new* RoomState
// (with seq bumped) or an error. Nothing here mutates its input.

import type { BotLevel, GameCtx, PlayerId } from "@fg/engine";
import { getGame } from "@fg/games";
import type {
  ChatBroadcast,
  ClientMessage,
  ErrorCode,
  PublicPlayer,
  PublicRoom,
  RoomStatus,
  StateMessage,
} from "@fg/protocol";

/** Lobby cap — larger than any game's maxPlayers; the game's own limits apply at start. */
export const MAX_ROOM_PLAYERS = 8;
/** Chat messages kept for players who join or reconnect later. */
export const CHAT_HISTORY = 50;

export interface Player {
  id: PlayerId;
  name: string;
  /** Secret that lets this player reclaim their seat after reconnecting. Never broadcast. */
  token: string;
  connected: boolean;
  /** A computer player: always "connected", never host, moved by the server. */
  bot?: true;
  /** This person asked for fast computer players (see `fastPace`). */
  fast?: true;
  /** Signed-in family profile (see accounts.ts): their finished games are recorded. Never broadcast. */
  profileId?: string;
}

/**
 * Shape version of a saved RoomState. Bump it when the shape changes, and teach
 * `loadRoom()` to upgrade the older one: rooms saved by the previous deploy are loaded by
 * the new code.
 */
export const ROOM_VERSION = 1;

export interface RoomState {
  v: number;
  code: string;
  createdAt: number;
  hostId: PlayerId | null;
  /** Seat order. */
  players: Player[];
  status: RoomStatus;
  seq: number;
  game?: {
    id: string;
    /** Who is seated in this game (connected room members at start), in seat order. */
    players: PlayerId[];
    state: unknown;
    /** House rules it was started with (games with an optionsSchema), kept for rematches. */
    options?: unknown;
    /** The game's `stateVersion` when it started (absent = 0). See `loadRoom()`. */
    stateVersion?: number;
  };
  /** Watching, not seated (mid-game joiners, or by choice). */
  spectators: Player[];
  /** Recent chat, oldest first. */
  chat: ChatBroadcast[];
  /** Difficulty for every bot in the room. */
  botLevel: BotLevel;
}

/** A room as some earlier deploy may have saved it: version 0 had no `v` and fewer fields. */
export type SavedRoom = Omit<RoomState, "v" | "spectators" | "chat" | "botLevel"> &
  Partial<Pick<RoomState, "v" | "spectators" | "chat" | "botLevel">>;

export type Role = "player" | "spectator";

export type RoomError = { error: ErrorCode; message: string };
export type Outcome<T = object> = ({ room: RoomState } & T) | RoomError;

export const isError = (o: object): o is RoomError => "error" in o;

const fail = (error: ErrorCode, message: string): RoomError => ({ error, message });

/**
 * Run code that calls into a game (setup, validate, apply, skipAction…) so that a bug in
 * one game can't take the room down with it: an exception becomes an INTERNAL error and
 * the room is left exactly as it was.
 */
function guarded<T extends object>(run: () => Outcome<T>): Outcome<T> {
  try {
    return run();
  } catch (e) {
    console.error("Game code threw", e);
    return fail("INTERNAL", "Something went wrong in the game.");
  }
}
const bump = (room: RoomState, changes: Partial<RoomState>): RoomState => ({
  ...room,
  ...changes,
  seq: room.seq + 1,
});

export function createRoom(code: string, now: number): RoomState {
  return {
    v: ROOM_VERSION,
    code,
    createdAt: now,
    hostId: null,
    players: [],
    status: "lobby",
    seq: 0,
    spectators: [],
    chat: [],
    botLevel: "medium",
  };
}

/**
 * Bring a room saved by any earlier deploy up to date, or null if there is none.
 * - Version 0 (no `v`): spectators, chat and botLevel could be missing.
 * - A game whose rules have moved on (its `stateVersion` changed, or the game is gone)
 *   can't be played on with the new code: the room goes back to the lobby, everyone keeps
 *   their seat, and the host can start again.
 */
export function loadRoom(saved: SavedRoom | null | undefined): RoomState | null {
  if (!saved) return null;
  const room: RoomState = {
    ...saved,
    v: ROOM_VERSION,
    spectators: saved.spectators ?? [],
    chat: saved.chat ?? [],
    botLevel: saved.botLevel ?? "medium",
  };
  const game = room.game;
  if (!game) return room;
  const def = getGame(game.id);
  // A room saved by a newer deploy (seen after a rollback) may hold a game this code
  // doesn't understand: start that over too.
  const newer = (saved.v ?? 0) > ROOM_VERSION;
  if (def && !newer && (game.stateVersion ?? 0) === (def.stateVersion ?? 0)) return room;
  const { game: _stale, ...rest } = room;
  return bump(rest, { status: "lobby" });
}

/**
 * Who can use host controls right now: the original host while they're online,
 * otherwise the first online player in seat order. Nothing is stored, so the
 * original host gets the role back when they reconnect.
 */
export function effectiveHost(room: RoomState): PlayerId | null {
  const host = room.players.find((p) => p.id === room.hostId);
  if (host?.connected) return host.id;
  return room.players.find((p) => p.connected && !p.bot)?.id ?? room.hostId;
}

/** Is any human (seated or watching) online? Bots only play while someone is. */
const humansOnline = (room: RoomState): boolean =>
  room.players.some((p) => p.connected && !p.bot) || room.spectators.some((p) => p.connected);

/** Spectator cap, separate from seats. */
export const MAX_SPECTATORS = 8;

/**
 * True while a game that can't be watched (hidden hands — see GameDefinition.allowSpectators)
 * is in progress. Newcomers are turned away and unseated viewers get no game view.
 */
function watchingBlocked(room: RoomState): boolean {
  const def = room.game && getGame(room.game.id);
  return room.status === "playing" && def?.allowSpectators === false;
}

/**
 * Handle `hello`. A known token re-binds the existing seat or spectator entry (any time),
 * and so does a signed-in profile that already has a seat (the same person on another phone).
 * Otherwise a new player is seated — unless they asked to watch, a game is in progress,
 * or every seat is taken, in which case they join as a spectator (or are refused, if the
 * game in progress can't be watched).
 * The first seated player becomes host.
 */
export function join(
  room: RoomState,
  name: string,
  token: string | undefined,
  newIdentity: () => { id: PlayerId; token: string },
  wantSpectate = false,
  profileId?: string,
): Outcome<{ player: Player; role: Role }> {
  const spectators = room.spectators;
  const seated =
    (token ? room.players.find((p) => p.token === token) : undefined) ??
    (profileId ? room.players.find((p) => p.profileId === profileId) : undefined);
  // One profile, one seat: signing in as someone already in this room (their other phone)
  // keeps this seat a guest, or the game would be recorded for them twice.
  const elsewhere = (id: PlayerId) =>
    !!profileId &&
    [...room.players, ...spectators].some((p) => p.profileId === profileId && p.id !== id);
  if (seated) {
    const keep = elsewhere(seated.id) ? undefined : profileId;
    const player = withProfile({ ...seated, name, connected: true }, keep);
    const players = room.players.map((p) => (p.id === player.id ? player : p));
    return { room: bump(room, { players }), player, role: "player" };
  }
  const watching = token ? spectators.find((p) => p.token === token) : undefined;
  if (watching) {
    const keep = elsewhere(watching.id) ? undefined : profileId;
    const player = withProfile({ ...watching, name, connected: true }, keep);
    const next = spectators.map((p) => (p.id === player.id ? player : p));
    return { room: bump(room, { spectators: next }), player, role: "spectator" };
  }

  const fresh = newIdentity();
  const keep = elsewhere(fresh.id) ? undefined : profileId;
  const player = withProfile({ ...fresh, name, connected: true }, keep);
  if (wantSpectate || room.status === "playing" || room.players.length >= MAX_ROOM_PLAYERS) {
    if (watchingBlocked(room)) {
      return fail(
        "NO_SPECTATORS",
        "This game can't be watched — open the link again once it's over",
      );
    }
    if (spectators.length >= MAX_SPECTATORS) return fail("ROOM_FULL", "This room is full");
    return { room: bump(room, { spectators: [...spectators, player] }), player, role: "spectator" };
  }
  return {
    room: bump(room, { players: [...room.players, player], hostId: room.hostId ?? player.id }),
    player,
    role: "player",
  };
}

/** Set (or, when signed out, clear) the profile a player plays as. */
function withProfile(p: Player, profileId: string | undefined): Player {
  const { profileId: _old, ...rest } = p;
  return profileId ? { ...rest, profileId } : rest;
}

/**
 * Handle `sit` (spectators, between games): move to the end of the seat list so the
 * next start/rematch includes them.
 */
export function sit(room: RoomState, by: PlayerId): Outcome {
  const spectators = room.spectators;
  const me = spectators.find((p) => p.id === by);
  if (!me) return fail("BAD_MESSAGE", "You already have a seat");
  if (room.status === "playing") return fail("GAME_IN_PROGRESS", "Wait for this game to finish");
  if (room.players.length >= MAX_ROOM_PLAYERS) return fail("ROOM_FULL", "Every seat is taken");
  return {
    room: bump(room, {
      players: [...room.players, me],
      spectators: spectators.filter((p) => p.id !== by),
      hostId: room.hostId ?? me.id,
    }),
  };
}

/** Mark a player's (or spectator's) connection status. Returns the same object if nothing changed. */
export function setConnected(room: RoomState, playerId: PlayerId, connected: boolean): RoomState {
  const flip = (list: Player[]) => list.map((x) => (x.id === playerId ? { ...x, connected } : x));
  const p = room.players.find((x) => x.id === playerId);
  if (p) return p.connected === connected ? room : bump(room, { players: flip(room.players) });
  const spectators = room.spectators;
  const s = spectators.find((x) => x.id === playerId);
  if (s && s.connected !== connected) return bump(room, { spectators: flip(spectators) });
  return room;
}

/** Handle `start` (host only). Seats every currently-connected player, in seat order. */
export function start(
  room: RoomState,
  by: PlayerId,
  gameId: string,
  ctx: GameCtx,
  options?: unknown,
): Outcome {
  if (effectiveHost(room) !== by) return fail("NOT_HOST", "Only the host can start a game");
  if (room.status === "playing") return fail("GAME_IN_PROGRESS", "A game is already in progress");
  const players = room.players.filter((p) => p.connected).map((p) => p.id);
  return startWith(room, gameId, players, ctx, options);
}

/**
 * Handle `rematch` (host only, after a game): same game, everyone online, and the
 * seat order rotated by one so a different player goes first.
 */
export function rematch(room: RoomState, by: PlayerId, ctx: GameCtx): Outcome {
  if (effectiveHost(room) !== by) return fail("NOT_HOST", "Only the host can start a rematch");
  if (room.status !== "over" || !room.game) return fail("NOT_OVER", "Finish the game first");
  const online = room.players.filter((p) => p.connected).map((p) => p.id);
  // Start with whoever sat after the previous first player (in room order).
  const prevFirst = room.players.findIndex((p) => p.id === room.game?.players[0]);
  const order = [...room.players.slice(prevFirst + 1), ...room.players.slice(0, prevFirst + 1)];
  const players = order.map((p) => p.id).filter((id) => online.includes(id));
  return startWith(room, room.game.id, players, ctx, room.game.options);
}

/** Names for computer players, used in order, skipping any already taken. */
const BOT_NAMES = ["Robo Raju", "Chip", "Bolt", "Pixel", "Gizmo", "Sprocket", "Widget", "Byte"];

/** Handle `addBot` (host only, between games): seat a computer player at the end. */
export function addBot(
  room: RoomState,
  by: PlayerId,
  newIdentity: () => { id: PlayerId; token: string },
): Outcome<{ player: Player }> {
  if (effectiveHost(room) !== by) return fail("NOT_HOST", "Only the host can add computers");
  if (room.status === "playing") return fail("GAME_IN_PROGRESS", "Wait for this game to finish");
  if (room.players.length >= MAX_ROOM_PLAYERS) return fail("ROOM_FULL", "Every seat is taken");
  const taken = new Set(room.players.map((p) => p.name));
  const name = BOT_NAMES.find((n) => !taken.has(n)) ?? `Bot ${room.players.length + 1}`;
  // The token is never sent to anyone, so nobody can claim a bot's seat.
  const player: Player = { ...newIdentity(), name, connected: true, bot: true };
  return { room: bump(room, { players: [...room.players, player] }), player };
}

/** Handle `removeBot` (host only, between games). */
export function removeBot(room: RoomState, by: PlayerId, botId: PlayerId): Outcome {
  if (effectiveHost(room) !== by) return fail("NOT_HOST", "Only the host can remove computers");
  if (room.status === "playing") return fail("GAME_IN_PROGRESS", "Wait for this game to finish");
  if (!room.players.some((p) => p.id === botId && p.bot)) {
    return fail("BAD_MESSAGE", "No such computer player");
  }
  return { room: bump(room, { players: room.players.filter((p) => p.id !== botId) }) };
}

/**
 * Handle `setBotLevel` (host only). Between games — or mid-game when playing solo, since
 * then nobody else is affected. Bots read the level on every move, so it applies at once.
 */
export function setBotLevel(room: RoomState, by: PlayerId, level: BotLevel): Outcome {
  if (effectiveHost(room) !== by) return fail("NOT_HOST", "Only the host can change difficulty");
  if (room.status === "playing" && !canHurry(room, by)) {
    return fail("GAME_IN_PROGRESS", "Wait for this game to finish");
  }
  return { room: bump(room, { botLevel: level }) };
}

/** Handle `setPace`: a seated person's own preference for quick computer players. */
export function setPace(room: RoomState, by: PlayerId, fast: boolean): Outcome {
  const me = room.players.find((p) => p.id === by && !p.bot);
  if (!me) return fail("NOT_A_PLAYER", "Only seated players can change the pace");
  if (!!me.fast === fast) return { room };
  const players = room.players.map((p) => {
    if (p.id !== by) return p;
    const { fast: _old, ...rest } = p;
    return fast ? { ...rest, fast: true as const } : rest;
  });
  return { room: bump(room, { players }) };
}

/** People seated and online (not computers). */
const humansSeated = (room: RoomState) => room.players.filter((p) => p.connected && !p.bot);

/**
 * Should computer players move quickly? Only when every person seated and online asked
 * for it, so a fast-pace preference never rushes anyone else at the table.
 */
export function fastPace(room: RoomState): boolean {
  const humans = humansSeated(room);
  return humans.length > 0 && humans.every((p) => p.fast);
}

/** May `by` skip the computers' thinking time? Only when they're the one person seated. */
export function canHurry(room: RoomState, by: PlayerId): boolean {
  const humans = humansSeated(room);
  return humans.length === 1 && humans[0]?.id === by;
}

/**
 * Handle `restartRound` (solo only, mid-game): a fresh deal of the round in progress via the
 * game's own restartRound hook, keeping earlier rounds' scores. Games without rounds start
 * over from setup() with the same seats (same order) and house rules.
 */
export function restartRound(room: RoomState, by: PlayerId, ctx: GameCtx): Outcome {
  if (!canHurry(room, by)) return fail("NOT_SOLO", "Only a solo player can restart");
  const game = room.game;
  const def = game && getGame(game.id);
  if (room.status !== "playing" || !game || !def) return fail("NOT_PLAYING", "No game to restart");
  if (!def.restartRound) return startWith(room, game.id, game.players, ctx, game.options);
  const restart = def.restartRound;
  return guarded(() => {
    const state = restart(game.state, ctx);
    if (state === null) return fail("CANT_RESTART", "Finish this round first");
    return { room: bump(room, { game: { ...game, state } }) };
  });
}

/** Bots the current game is waiting on (empty if none, or if no human is around to watch). */
export function dueBots(room: RoomState): PlayerId[] {
  const game = room.game;
  const def = game && getGame(game.id);
  if (room.status !== "playing" || !game || !def?.bot || !humansOnline(room)) return [];
  const bots = new Set(room.players.filter((p) => p.bot).map((p) => p.id));
  return def.activePlayers(game.state).filter((p) => bots.has(p));
}

/**
 * Let every bot the game is waiting on *right now* make its move (several at once in
 * a simultaneous phase like Qwixx's white dice). Bots that only become active because
 * of these moves wait for the next step, so humans can follow along.
 * Returns null if no bot moved.
 */
export function botStep(room: RoomState, ctx: GameCtx): Outcome | null {
  const def = room.game && getGame(room.game.id);
  const due = dueBots(room);
  if (!def?.bot || due.length === 0) return null;
  let r = room;
  let moved = false;
  for (const id of due) {
    const game = r.game;
    if (r.status !== "playing" || !game || !def.activePlayers(game.state).includes(id)) continue;
    // The bot's move goes through the same checks as a human's. If it somehow picks
    // something illegal, fall back to the game's skip action so the game can't stall.
    const state = game.state;
    const level = r.botLevel;
    const choices = [
      () => def.bot?.(state, id, level, ctx) ?? null,
      () => def.skipAction?.(state, id) ?? null,
    ];
    for (const choose of choices) {
      const action = attempt(choose);
      if (action === null) continue;
      const out = act(r, id, action, ctx);
      if (isError(out)) continue;
      r = out.room;
      moved = true;
      break;
    }
  }
  return moved ? { room: r } : null;
}

/** The game's suggestion, or null if it has none or its code threw. */
function attempt(choose: () => unknown): unknown {
  try {
    return choose();
  } catch (e) {
    console.error("Game code threw choosing a move", e);
    return null;
  }
}

function startWith(
  room: RoomState,
  gameId: string,
  players: PlayerId[],
  ctx: GameCtx,
  rawOptions?: unknown,
): Outcome {
  const def = getGame(gameId);
  if (!def) return fail("UNKNOWN_GAME", `Unknown game "${gameId}"`);
  if (players.length < def.minPlayers || players.length > def.maxPlayers) {
    const range =
      def.minPlayers === def.maxPlayers
        ? `${def.minPlayers}`
        : `${def.minPlayers}–${def.maxPlayers}`;
    return fail("WRONG_PLAYER_COUNT", `${def.name} needs ${range} players`);
  }
  if (def.playerCounts && !def.playerCounts.includes(players.length)) {
    const counts = def.playerCounts;
    const list = `${counts.slice(0, -1).join(", ")} or ${counts.at(-1)}`;
    return fail("WRONG_PLAYER_COUNT", `${def.name} needs ${list} players`);
  }
  const bots = room.players.filter((p) => p.bot && players.includes(p.id));
  if (bots.length > 0 && !def.bot) {
    return fail(
      "BOTS_UNSUPPORTED",
      `${def.name} can't be played with computers — remove them first`,
    );
  }
  // Options reach setup() only through the game's own schema; other games never see them.
  let options: unknown;
  if (def.optionsSchema) {
    const parsed = def.optionsSchema.safeParse(rawOptions ?? {});
    if (!parsed.success) return fail("BAD_OPTIONS", `Those ${def.name} options aren't valid`);
    options = parsed.data;
  }
  return guarded(() => {
    const state = def.setup(players, ctx, options);
    const status = def.result(state).over ? "over" : "playing";
    const game = {
      id: def.id,
      players,
      state,
      ...(options === undefined ? {} : { options }),
      ...(def.stateVersion === undefined ? {} : { stateVersion: def.stateVersion }),
    };
    return { room: bump(room, { status, game }) };
  });
}

/**
 * Handle `skip` (host only): for every active player who is offline, apply the game's
 * skipAction on their behalf, repeating while that unblocks more absent players.
 */
export function skip(room: RoomState, by: PlayerId, ctx: GameCtx): Outcome {
  if (effectiveHost(room) !== by) return fail("NOT_HOST", "Only the host can skip players");
  const game = room.game;
  if (room.status !== "playing" || !game) return fail("NOT_PLAYING", "No game in progress");
  const def = getGame(game.id);
  const skipAction = def?.skipAction;
  if (!def || !skipAction) return fail("NOTHING_TO_SKIP", "This game can't skip players");

  const offline = new Set(room.players.filter((p) => !p.connected).map((p) => p.id));
  let r = room;
  let applied = 0;
  // Bounded loop: each pass handles the absent players the game is currently waiting on.
  // Every skip goes through act(), like a move the player made themselves.
  for (let guard = 0; guard < 20 && r.status === "playing" && r.game; guard++) {
    const absent = def.activePlayers(r.game.state).filter((p) => offline.has(p));
    let progressed = false;
    for (const p of absent) {
      const state = r.game?.state;
      if (r.status !== "playing" || state === undefined) break; // that skip ended the game
      const action = attempt(() => skipAction(state, p));
      if (action === null) continue;
      const out = act(r, p, action, ctx);
      if (isError(out)) continue;
      r = out.room;
      applied++;
      progressed = true;
    }
    if (!progressed) break;
  }
  if (applied === 0) return fail("NOTHING_TO_SKIP", "Nobody offline is holding up the game");
  return { room: r };
}

/**
 * Handle `chat`. Chat is not part of the game snapshot, so seq is not bumped;
 * the caller broadcasts the returned entry separately.
 */
export function chat(
  room: RoomState,
  by: PlayerId,
  text: string,
  now: number,
): Outcome<{ entry: ChatBroadcast }> {
  const entry: ChatBroadcast = { type: "chat", from: by, text, at: now };
  const history = [...room.chat, entry].slice(-CHAT_HISTORY);
  return { room: { ...room, chat: history }, entry };
}

/** Handle `action`: shape-check with the game's schema, validate, apply. */
export function act(room: RoomState, by: PlayerId, rawAction: unknown, ctx: GameCtx): Outcome {
  const game = room.game;
  if (room.status !== "playing" || !game) return fail("NOT_PLAYING", "No game in progress");
  const def = getGame(game.id);
  if (!def) return fail("UNKNOWN_GAME", `Unknown game "${game.id}"`);

  return guarded(() => {
    const parsed = def.actionSchema.safeParse(rawAction);
    if (!parsed.success) return fail("BAD_MESSAGE", "Malformed action");
    const reason = def.validate(game.state, parsed.data, by);
    if (reason !== null) return fail("ILLEGAL_ACTION", reason);
    const state = def.apply(game.state, parsed.data, by, ctx);
    const status = def.result(state).over ? "over" : "playing";
    return { room: bump(room, { status, game: { ...game, state } }) };
  });
}

/**
 * Messages that only change the room through the pure functions above. The DO handles
 * the rest itself: `hello` (D1 lookup, socket attachment), `hurry` (the alarm), `react`
 * (not stored) and `chat` (stored, but broadcast on its own).
 */
export type RoomMessage = Exclude<ClientMessage, { type: "hello" | "hurry" | "react" | "chat" }>;

/** What `handle` needs from the outside world: randomness/time, and new player ids. */
export interface RoomDeps {
  ctx: () => GameCtx;
  newIdentity: () => { id: PlayerId; token: string };
}

/**
 * Apply one message from player `by`. Returns the new room, the same room object when
 * nothing changed (nothing to save or send), or an error for the sender only.
 */
export function handle(room: RoomState, by: PlayerId, msg: RoomMessage, deps: RoomDeps): Outcome {
  switch (msg.type) {
    case "start":
      return start(room, by, msg.gameId, deps.ctx(), msg.options);
    case "action":
      return act(room, by, msg.action, deps.ctx());
    case "rematch":
      return rematch(room, by, deps.ctx());
    case "sit":
      return sit(room, by);
    case "addBot":
      return addBot(room, by, deps.newIdentity);
    case "removeBot":
      return removeBot(room, by, msg.playerId);
    case "setBotLevel":
      return setBotLevel(room, by, msg.level);
    case "restartRound":
      return restartRound(room, by, deps.ctx());
    case "setPace":
      return setPace(room, by, msg.fast);
    case "skip":
      return skip(room, by, deps.ctx());
    default:
      return msg satisfies never;
  }
}

/** How one person did in a finished game. */
interface Placing {
  won: boolean;
  score: number | null;
}

/**
 * A finished game, as the leaderboard records it: one entry per signed-in person seated,
 * and one per guest, kept by seat token until they make a profile and claim it.
 */
export interface GameRecord {
  gameId: string;
  roomCode: string;
  /** Everyone seated, people and computers. */
  seats: number;
  bots: number;
  /** The computers' difficulty, or null when there were none. */
  botLevel: BotLevel | null;
  players: (Placing & { profileId: string })[];
  /** Seat tokens are secret: the server stores them only hashed, and never sends them. */
  guests: (Placing & { token: string })[];
}

/**
 * The record to save when `prev → next` ends a game (playing → over), or null. Restarts and
 * abandoned games leave no record; computers are counted, not recorded.
 */
export function finishedGame(prev: RoomState | null, next: RoomState): GameRecord | null {
  const game = next.game;
  const def = game && getGame(game.id);
  if (prev?.status !== "playing" || next.status !== "over" || !game || !def) return null;
  const seated = game.players
    .map((id) => next.players.find((p) => p.id === id))
    .filter((p): p is Player => p !== undefined);
  const result = def.result(game.state);
  const placing = (p: Player): Placing => ({
    won: result.winners?.includes(p.id) ?? false,
    score: result.scores?.[p.id] ?? null,
  });
  const people = seated.filter((p) => !p.bot);
  const players = people.flatMap((p) =>
    p.profileId ? [{ profileId: p.profileId, ...placing(p) }] : [],
  );
  const guests = people.flatMap((p) => (p.profileId ? [] : [{ token: p.token, ...placing(p) }]));
  if (people.length === 0) return null;
  const bots = seated.filter((p) => p.bot).length;
  return {
    gameId: game.id,
    roomCode: next.code,
    seats: seated.length,
    bots,
    botLevel: bots > 0 ? next.botLevel : null,
    players,
    guests,
  };
}

function publicPlayer({ id, name, connected, bot, profileId }: Player): PublicPlayer {
  if (bot) return { id, name, connected, bot };
  return profileId ? { id, name, connected, signedIn: true } : { id, name, connected };
}

function publicRoom(room: RoomState): PublicRoom {
  return {
    code: room.code,
    hostId: effectiveHost(room),
    players: room.players.map(publicPlayer),
    spectators: room.spectators.map(publicPlayer),
    status: room.status,
    botLevel: room.botLevel,
  };
}

/** The full snapshot one player receives. Games must handle non-seated viewers in viewFor. */
export function stateFor(room: RoomState, playerId: PlayerId): StateMessage {
  const msg: StateMessage = { type: "state", seq: room.seq, room: publicRoom(room) };
  const def = room.game && getGame(room.game.id);
  if (room.game && def) {
    msg.gameId = room.game.id;
    msg.gamePlayers = room.game.players;
    // Someone without a seat in a game that can't be watched gets no view at all.
    const shut = watchingBlocked(room) && !room.game.players.includes(playerId);
    if (!shut) msg.view = def.viewFor(room.game.state, playerId);
    msg.activePlayers = def.activePlayers(room.game.state);
    msg.result = def.result(room.game.state);
  }
  return msg;
}
