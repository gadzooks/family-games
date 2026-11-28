// Room logic, independent of Durable Objects and WebSockets so it can be unit-tested
// in plain Node. The GameRoom DO (game-room.ts) is thin glue around these functions.
//
// Every function takes the current RoomState and returns either a *new* RoomState
// (with seq bumped) or an error. Nothing here mutates its input.

import type { GameCtx, PlayerId } from "@fg/engine";
import { getGame } from "@fg/games";
import type { ErrorCode, PublicRoom, RoomStatus, StateMessage } from "@fg/protocol";

/** Lobby cap — larger than any game's maxPlayers; the game's own limits apply at start. */
export const MAX_ROOM_PLAYERS = 8;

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
}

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
 * Handle `hello`. A known token re-binds the existing seat (any time);
 * otherwise a new player is seated, which is only allowed in the lobby.
 * The first player to join becomes host.
 */
export function join(
  room: RoomState,
  name: string,
  token: string | undefined,
  newIdentity: () => { id: PlayerId; token: string },
): Outcome<{ player: Player }> {
  const existing = token ? room.players.find((p) => p.token === token) : undefined;
  if (existing) {
    const player = { ...existing, name, connected: true };
    const players = room.players.map((p) => (p.id === player.id ? player : p));
    return { room: bump(room, { players }), player };
  }
  if (room.status !== "lobby") return fail("GAME_IN_PROGRESS", "A game is already in progress");
  if (room.players.length >= MAX_ROOM_PLAYERS) return fail("ROOM_FULL", "This room is full");

  const player: Player = { ...newIdentity(), name, connected: true };
  return {
    room: bump(room, { players: [...room.players, player], hostId: room.hostId ?? player.id }),
    player,
  };
}

/** Mark a player's connection status. Returns the same object if nothing changed. */
export function setConnected(room: RoomState, playerId: PlayerId, connected: boolean): RoomState {
  const p = room.players.find((x) => x.id === playerId);
  if (!p || p.connected === connected) return room;
  return bump(room, {
    players: room.players.map((x) => (x.id === playerId ? { ...x, connected } : x)),
  });
}

/** Handle `start` (host only). Seats every currently-connected player, in seat order. */
export function start(room: RoomState, by: PlayerId, gameId: string, ctx: GameCtx): Outcome {
  if (room.hostId !== by) return fail("NOT_HOST", "Only the host can start a game");
  if (room.status === "playing") return fail("GAME_IN_PROGRESS", "A game is already in progress");
  const def = getGame(gameId);
  if (!def) return fail("UNKNOWN_GAME", `Unknown game "${gameId}"`);

  const players = room.players.filter((p) => p.connected).map((p) => p.id);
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
    hostId: room.hostId,
    players: room.players.map(({ id, name, connected }) => ({ id, name, connected })),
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
