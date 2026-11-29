// Room logic, independent of Durable Objects and WebSockets so it can be unit-tested
// in plain Node. The GameRoom DO (game-room.ts) is thin glue around these functions.
//
// Every function takes the current RoomState and returns either a *new* RoomState
// (with seq bumped) or an error. Nothing here mutates its input.

import type { GameCtx, PlayerId } from "@fg/engine";
import { getGame } from "@fg/games";
import type { ChatBroadcast, ErrorCode, PublicRoom, RoomStatus, StateMessage } from "@fg/protocol";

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
}

export interface RoomState {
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
  };
  /** Watching, not seated (mid-game joiners, or by choice). Optional for older saved rooms. */
  spectators?: Player[];
  /** Recent chat, oldest first. Optional so rooms saved before chat existed still load. */
  chat?: ChatBroadcast[];
}

export type Role = "player" | "spectator";

export type RoomError = { error: ErrorCode; message: string };
export type Outcome<T = object> = ({ room: RoomState } & T) | RoomError;

export const isError = (o: object): o is RoomError => "error" in o;

const fail = (error: ErrorCode, message: string): RoomError => ({ error, message });
const bump = (room: RoomState, changes: Partial<RoomState>): RoomState => ({
  ...room,
  ...changes,
  seq: room.seq + 1,
});

export function createRoom(code: string, now: number): RoomState {
  return { code, createdAt: now, hostId: null, players: [], status: "lobby", seq: 0 };
}

/**
 * Who can use host controls right now: the original host while they're online,
 * otherwise the first online player in seat order. Nothing is stored, so the
 * original host gets the role back when they reconnect.
 */
export function effectiveHost(room: RoomState): PlayerId | null {
  const host = room.players.find((p) => p.id === room.hostId);
  if (host?.connected) return host.id;
  return room.players.find((p) => p.connected)?.id ?? room.hostId;
}

/** Spectator cap, separate from seats. */
export const MAX_SPECTATORS = 8;

/**
 * Handle `hello`. A known token re-binds the existing seat or spectator entry (any time).
 * Otherwise a new player is seated — unless they asked to watch, a game is in progress,
 * or every seat is taken, in which case they join as a spectator.
 * The first seated player becomes host.
 */
export function join(
  room: RoomState,
  name: string,
  token: string | undefined,
  newIdentity: () => { id: PlayerId; token: string },
  wantSpectate = false,
): Outcome<{ player: Player; role: Role }> {
  const spectators = room.spectators ?? [];
  const seated = token ? room.players.find((p) => p.token === token) : undefined;
  if (seated) {
    const player = { ...seated, name, connected: true };
    const players = room.players.map((p) => (p.id === player.id ? player : p));
    return { room: bump(room, { players }), player, role: "player" };
  }
  const watching = token ? spectators.find((p) => p.token === token) : undefined;
  if (watching) {
    const player = { ...watching, name, connected: true };
    const next = spectators.map((p) => (p.id === player.id ? player : p));
    return { room: bump(room, { spectators: next }), player, role: "spectator" };
  }

  const player: Player = { ...newIdentity(), name, connected: true };
  if (wantSpectate || room.status === "playing" || room.players.length >= MAX_ROOM_PLAYERS) {
    if (spectators.length >= MAX_SPECTATORS) return fail("ROOM_FULL", "This room is full");
    return { room: bump(room, { spectators: [...spectators, player] }), player, role: "spectator" };
  }
  return {
    room: bump(room, { players: [...room.players, player], hostId: room.hostId ?? player.id }),
    player,
    role: "player",
  };
}

/**
 * Handle `sit` (spectators, between games): move to the end of the seat list so the
 * next start/rematch includes them.
 */
export function sit(room: RoomState, by: PlayerId): Outcome {
  const spectators = room.spectators ?? [];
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
  const spectators = room.spectators ?? [];
  const s = spectators.find((x) => x.id === playerId);
  if (s && s.connected !== connected) return bump(room, { spectators: flip(spectators) });
  return room;
}

/** Handle `start` (host only). Seats every currently-connected player, in seat order. */
export function start(room: RoomState, by: PlayerId, gameId: string, ctx: GameCtx): Outcome {
  if (effectiveHost(room) !== by) return fail("NOT_HOST", "Only the host can start a game");
  if (room.status === "playing") return fail("GAME_IN_PROGRESS", "A game is already in progress");
  const players = room.players.filter((p) => p.connected).map((p) => p.id);
  return startWith(room, gameId, players, ctx);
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
  return startWith(room, room.game.id, players, ctx);
}

function startWith(room: RoomState, gameId: string, players: PlayerId[], ctx: GameCtx): Outcome {
  const def = getGame(gameId);
  if (!def) return fail("UNKNOWN_GAME", `Unknown game "${gameId}"`);
  if (players.length < def.minPlayers || players.length > def.maxPlayers) {
    const range =
      def.minPlayers === def.maxPlayers
        ? `${def.minPlayers}`
        : `${def.minPlayers}–${def.maxPlayers}`;
    return fail("WRONG_PLAYER_COUNT", `${def.name} needs ${range} players`);
  }
  // Note: client-sent `options` are deliberately not passed to setup() until a game
  // defines a schema for them (see DECISIONS.md).
  const state = def.setup(players, ctx);
  const status = def.result(state).over ? "over" : "playing";
  return { room: bump(room, { status, game: { id: def.id, players, state } }) };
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
  if (!def?.skipAction) return fail("NOTHING_TO_SKIP", "This game can't skip players");

  const offline = new Set(room.players.filter((p) => !p.connected).map((p) => p.id));
  let state = game.state;
  let applied = 0;
  // Bounded loop: each pass handles the absent players the game is currently waiting on.
  for (let guard = 0; guard < 20; guard++) {
    const absent = def.activePlayers(state).filter((p) => offline.has(p));
    let progressed = false;
    for (const p of absent) {
      const action = def.skipAction(state, p);
      if (action === null || def.validate(state, action, p) !== null) continue;
      state = def.apply(state, action, p, ctx);
      applied++;
      progressed = true;
      if (def.result(state).over) break;
    }
    if (!progressed || def.result(state).over) break;
  }
  if (applied === 0) return fail("NOTHING_TO_SKIP", "Nobody offline is holding up the game");
  const status = def.result(state).over ? "over" : "playing";
  return { room: bump(room, { status, game: { ...game, state } }) };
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
  const history = [...(room.chat ?? []), entry].slice(-CHAT_HISTORY);
  return { room: { ...room, chat: history }, entry };
}

/** Handle `action`: shape-check with the game's schema, validate, apply. */
export function act(room: RoomState, by: PlayerId, rawAction: unknown, ctx: GameCtx): Outcome {
  const game = room.game;
  if (room.status !== "playing" || !game) return fail("NOT_PLAYING", "No game in progress");
  const def = getGame(game.id);
  if (!def) return fail("UNKNOWN_GAME", `Unknown game "${game.id}"`);

  const parsed = def.actionSchema.safeParse(rawAction);
  if (!parsed.success) return fail("BAD_MESSAGE", "Malformed action");
  const reason = def.validate(game.state, parsed.data, by);
  if (reason !== null) return fail("ILLEGAL_ACTION", reason);

  const state = def.apply(game.state, parsed.data, by, ctx);
  const status = def.result(state).over ? "over" : "playing";
  return { room: bump(room, { status, game: { ...game, state } }) };
}

export function publicRoom(room: RoomState): PublicRoom {
  return {
    code: room.code,
    hostId: effectiveHost(room),
    players: room.players.map(({ id, name, connected }) => ({ id, name, connected })),
    spectators: (room.spectators ?? []).map(({ id, name, connected }) => ({ id, name, connected })),
    status: room.status,
  };
}

/** The full snapshot one player receives. Games must handle non-seated viewers in viewFor. */
export function stateFor(room: RoomState, playerId: PlayerId): StateMessage {
  const msg: StateMessage = { type: "state", seq: room.seq, room: publicRoom(room) };
  const def = room.game && getGame(room.game.id);
  if (room.game && def) {
    msg.gameId = room.game.id;
    msg.gamePlayers = room.game.players;
    msg.view = def.viewFor(room.game.state, playerId);
    msg.activePlayers = def.activePlayers(room.game.state);
    msg.result = def.result(room.game.state);
  }
  return msg;
}
