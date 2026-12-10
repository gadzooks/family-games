import { z } from "zod";
import { MAX_NAME_LENGTH } from "./messages";

// ---------------------------------------------------------------------------
// Family profiles and the leaderboard (HTTP, /api/profiles…, /api/me, /api/leaderboard).
// Request bodies are parsed with these schemas on the server; responses are plain types.
// A signed-in device sends its session as `Authorization: Bearer <session>`.
// ---------------------------------------------------------------------------

/** Exactly four digits. */
export const pinSchema = z.string().regex(/^\d{4}$/, "A PIN is 4 digits");

/** POST /api/profiles: add yourself to the family. */
export const createProfileSchema = z.object({
  name: z.string().trim().min(1).max(MAX_NAME_LENGTH),
  pin: pinSchema,
});

/**
 * POST /api/profiles/:id/sign-in. If the admin has reset this profile's PIN, the PIN given
 * here becomes the new one.
 */
export const signInSchema = z.object({ pin: pinSchema });

/** PATCH /api/me: your own settings. */
export const updateMeSchema = z.object({ hidden: z.boolean() });

export type CreateProfileRequest = z.infer<typeof createProfileSchema>;
export type SignInRequest = z.infer<typeof signInSchema>;
export type UpdateMeRequest = z.infer<typeof updateMeSchema>;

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
