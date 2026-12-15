import { BOT_LEVELS } from "@fg/engine";
import { z } from "zod";
import { MAX_NAME_LENGTH } from "./messages";

// ---------------------------------------------------------------------------
// Family profiles and the leaderboard (HTTP, /api/profiles…, /api/me, /api/leaderboard).
// Request bodies are parsed with these schemas on the server; responses are plain types.
// A signed-in device sends its session as `Authorization: Bearer <session>`.
// ---------------------------------------------------------------------------

/** Exactly four digits. */
export const pinSchema = z.string().regex(/^\d{4}$/, "A PIN is 4 digits");

/**
 * POST /api/profiles: add yourself to the family. `guestTokens`: the seat tokens this phone
 * holds, so the games it played as a guest join the new profile's record. A bonus: a list
 * that doesn't fit is ignored, never a reason to refuse the profile.
 */
export const createProfileSchema = z.object({
  name: z.string().trim().min(1).max(MAX_NAME_LENGTH),
  pin: pinSchema,
  guestTokens: z.array(z.string().min(8).max(64)).max(200).optional().catch(undefined),
});

/**
 * POST /api/profiles/:id/sign-in. If the admin has reset this profile's PIN, the PIN given
 * here becomes the new one.
 */
export const signInSchema = z.object({ pin: pinSchema });

/** PATCH /api/me: your own settings. */
export const updateMeSchema = z.object({ hidden: z.boolean() });

/**
 * POST /api/results: a solo game finished on a phone with no network, sent once it's back.
 * It's the session's own result: one person against `bots` computers (seats = bots + 1).
 * `clientId` is the phone's own id for the game, so sending it again saves nothing new.
 */
export const offlineResultSchema = z.object({
  clientId: z.string().min(8).max(64),
  gameId: z.string().min(1).max(50),
  /** When the game ended, by the phone's clock (ms since 1970). */
  finishedAt: z.number().int().positive(),
  bots: z.number().int().min(1).max(20),
  botLevel: z.enum(BOT_LEVELS),
  won: z.boolean(),
  score: z.number().finite().nullable(),
});

export type CreateProfileRequest = z.infer<typeof createProfileSchema>;
export type SignInRequest = z.infer<typeof signInSchema>;
export type UpdateMeRequest = z.infer<typeof updateMeSchema>;
export type OfflineResult = z.infer<typeof offlineResultSchema>;

/** One entry of the "Who's playing?" picker (GET /api/profiles). */
export interface ProfileSummary {
  id: string;
  name: string;
  /** The admin reset this PIN: the next sign-in sets a new one. */
  needsPin: boolean;
}

/** The signed-in profile (GET /api/me, and part of every sign-in response). */
export interface Me {
  id: string;
  name: string;
  /** Scores left out of everyone else's leaderboard. */
  hidden: boolean;
  /** May reset other people's PINs. */
  isAdmin: boolean;
}

/** POST /api/profiles and POST /api/profiles/:id/sign-in. Keep `session` (localStorage). */
export interface SignInResponse {
  session: string;
  me: Me;
}

/** One row of the leaderboard: a person's record in one game (or all games). */
export interface LeaderboardRow {
  profileId: string;
  name: string;
  played: number;
  wins: number;
  /** Wins in a row up to their latest game (on this board: this game, these opponents). */
  streak: number;
  /** Their longest run of wins on this board. */
  best: number;
  /** Only present on your own row when your scores are hidden from everyone else. */
  hidden?: true;
}

/**
 * GET /api/leaderboard?game=<id>&vs=family|computers. No `game` means every game.
 * `vs=family`: games with no computer players; `vs=computers`: games with at least one.
 */
export interface LeaderboardResponse {
  game: string | null;
  vs: "family" | "computers";
  rows: LeaderboardRow[];
}

export const leaderboardQuerySchema = z.object({
  game: z.string().min(1).max(50).optional(),
  vs: z.enum(["family", "computers"]).default("family"),
});
