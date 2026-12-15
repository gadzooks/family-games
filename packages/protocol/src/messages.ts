import { BOT_LEVELS, type BotLevel } from "@fg/engine";
import { z } from "zod";

// ---------------------------------------------------------------------------
// Client → server. Every inbound message is parsed with `clientMessageSchema`.
// ---------------------------------------------------------------------------

export const MAX_NAME_LENGTH = 24;
export const MAX_CHAT_LENGTH = 300;
/**
 * Keep-alive frames. Sent as raw text, not JSON: the Durable Object runtime answers
 * PING with PONG on its own (no Zod parsing, no wake-up from hibernation).
 */
export const PING = "ping";
export const PONG = "pong";

/** Inbound frames bigger than this are rejected before JSON parsing. */
export const MAX_MESSAGE_BYTES = 4096;

export const helloSchema = z.object({
  type: z.literal("hello"),
  name: z.string().trim().min(1).max(MAX_NAME_LENGTH),
  /** Seat-reclaim token from a previous `welcome`. */
  token: z.string().min(1).max(100).optional(),
  /** Join as a spectator even if a seat is free. (Mid-game joiners always spectate.) */
  spectate: z.boolean().optional(),
  /**
   * A signed-in family profile's session (see accounts.ts). The server looks it up, seats
   * the player under the profile's name, and records the game for the leaderboard.
   * Without it (or if it's unknown) the player joins as a guest.
   */
  session: z.string().min(1).max(100).optional(),
});

export const startSchema = z.object({
  type: z.literal("start"),
  gameId: z.string().min(1).max(50),
  options: z.unknown().optional(),
});

export const actionSchema = z.object({
  type: z.literal("action"),
  /** Shape is game-specific; validated by the game's own `actionSchema`. */
  action: z.unknown(),
});

export const chatSchema = z.object({
  type: z.literal("chat"),
  text: z.string().trim().min(1).max(MAX_CHAT_LENGTH),
});

/** The only emoji that can be sent as reactions. */
export const REACTIONS = ["🎉", "😂", "😱", "👏", "😭", "🔥"] as const;
export type Reaction = (typeof REACTIONS)[number];

/** A quick emoji that floats over everyone's screen. Not stored. */
export const reactSchema = z.object({ type: z.literal("react"), emoji: z.enum(REACTIONS) });

export const rematchSchema = z.object({ type: z.literal("rematch") });

/** Host only: act (via the game's skipAction) for active players who are offline. */
export const skipSchema = z.object({ type: z.literal("skip") });

/** Spectator only, between games: take a seat for the next game. */
export const sitSchema = z.object({ type: z.literal("sit") });

/** How well computer players play: the engine's levels, re-exported for clients. */
export { BOT_LEVELS };
export type BotLevelName = BotLevel;

/** Host only, between games: seat a computer player. */
export const addBotSchema = z.object({ type: z.literal("addBot") });

/** Host only, between games: remove a computer player. */
export const removeBotSchema = z.object({
  type: z.literal("removeBot"),
  playerId: z.string().min(1).max(50),
});

/**
 * Host only: difficulty for every computer player in the room. Between games — or at any
 * time when the sender is the only person seated (solo against computers).
 */
export const setBotLevelSchema = z.object({
  type: z.literal("setBotLevel"),
  level: z.enum(BOT_LEVELS),
});

/**
 * This player's pacing preference: hurry computer players along. The server only speeds
 * them up when every person seated in the room has asked for it (so nobody else is rushed).
 */
export const setPaceSchema = z.object({ type: z.literal("setPace"), fast: z.boolean() });

/**
 * "Skip the wait" (Space bar): make the computer player that's up move now. Only honoured
 * when the sender is the only person seated (solo against computers); otherwise ignored.
 */
export const hurrySchema = z.object({ type: z.literal("hurry") });

/**
 * Solo only (the sender is the only person seated): deal the current round again — or,
 * for games without rounds, start the game over with the same seats and house rules.
 */
export const restartRoundSchema = z.object({ type: z.literal("restartRound") });

export const clientMessageSchema = z.discriminatedUnion("type", [
  helloSchema,
  startSchema,
  actionSchema,
  chatSchema,
  reactSchema,
  rematchSchema,
  skipSchema,
  sitSchema,
  addBotSchema,
  removeBotSchema,
  setBotLevelSchema,
  setPaceSchema,
  hurrySchema,
  restartRoundSchema,
]);

export type HelloMessage = z.infer<typeof helloSchema>;
export type StartMessage = z.infer<typeof startSchema>;
export type ActionMessage = z.infer<typeof actionSchema>;
export type ChatMessage = z.infer<typeof chatSchema>;
export type ReactMessage = z.infer<typeof reactSchema>;
export type RematchMessage = z.infer<typeof rematchSchema>;
export type SkipMessage = z.infer<typeof skipSchema>;
export type SitMessage = z.infer<typeof sitSchema>;
export type AddBotMessage = z.infer<typeof addBotSchema>;
export type RemoveBotMessage = z.infer<typeof removeBotSchema>;
export type SetBotLevelMessage = z.infer<typeof setBotLevelSchema>;
export type SetPaceMessage = z.infer<typeof setPaceSchema>;
export type HurryMessage = z.infer<typeof hurrySchema>;
export type RestartRoundMessage = z.infer<typeof restartRoundSchema>;
export type ClientMessage = z.infer<typeof clientMessageSchema>;

// ---------------------------------------------------------------------------
// Server → client. Produced only by our own server, so plain types suffice.
// ---------------------------------------------------------------------------

export type RoomStatus = "lobby" | "playing" | "over";

export interface PublicPlayer {
  id: string;
  name: string;
  connected: boolean;
  /** A computer player (always connected, never host). */
  bot?: true;
  /**
   * Playing as a family profile, so their finished games count. Which profile is never
   * sent; this only lets a guest's own screen offer "Save my scores".
   */
  signedIn?: true;
}

export interface PublicRoom {
  code: string;
  hostId: string | null;
  players: PublicPlayer[];
  /** Watching, not seated. They get state and chat but can't act. */
  spectators: PublicPlayer[];
  status: RoomStatus;
  /** Difficulty of the room's computer players. */
  botLevel: BotLevelName;
}

export interface WelcomeMessage {
  type: "welcome";
  playerId: string;
  /** Secret; store it (localStorage, keyed by room code) to reclaim this seat. */
  token: string;
  roomCode: string;
  /** "spectator" when watching instead of seated. */
  role: "player" | "spectator";
}

export interface GameResultPayload {
  over: boolean;
  winners?: string[];
  scores?: Record<string, number>;
}

export interface StateMessage {
  type: "state";
  /** Increases by one on every change to the room. Full snapshot every time. */
  seq: number;
  room: PublicRoom;
  gameId?: string;
  /** Players seated in the current game, in seat order. */
  gamePlayers?: string[];
  /** Game-specific per-player view (from the game's `viewFor`). */
  view?: unknown;
  activePlayers?: string[];
  result?: GameResultPayload;
}

export const ERROR_CODES = [
  "BAD_MESSAGE",
  "NOT_JOINED",
  "ALREADY_JOINED",
  "ROOM_FULL",
  "GAME_IN_PROGRESS",
  "NOT_HOST",
  "UNKNOWN_GAME",
  "WRONG_PLAYER_COUNT",
  "NOT_PLAYING",
  "ILLEGAL_ACTION",
  "NOT_OVER",
  "NOTHING_TO_SKIP",
  "BOTS_UNSUPPORTED",
  "NO_SPECTATORS",
  "NOT_A_PLAYER",
  "BAD_OPTIONS",
  "NOT_SOLO",
  "CANT_RESTART",
  /** A game's own code failed. Nothing changed; the room carries on. */
  "INTERNAL",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export interface ErrorMessage {
  type: "error";
  code: ErrorCode;
  message: string;
}

export interface ChatBroadcast {
  type: "chat";
  /** Player id of the sender. */
  from: string;
  text: string;
  /** Epoch ms (server clock). */
  at: number;
}

export interface ReactionBroadcast {
  type: "reaction";
  /** Player id of the sender. */
  from: string;
  emoji: Reaction;
}

export type ServerMessage =
  | WelcomeMessage
  | StateMessage
  | ErrorMessage
  | ChatBroadcast
  | ReactionBroadcast;

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------

/** Response body of GET /api/health. */
export interface HealthResponse {
  ok: true;
  service: string;
  time: string;
}

/** Response body of POST /api/rooms. */
export interface CreateRoomResponse {
  code: string;
}
