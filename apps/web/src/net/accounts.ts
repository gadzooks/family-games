// Family profiles and the leaderboard over HTTP (see apps/server/src/app.ts).
import type { LeaderboardResponse, Me, ProfileSummary, SignInResponse } from "@fg/protocol";
import {
  adoptPendingResults,
  dropPendingResult,
  forgetSignIn,
  savedMe,
  savedPendingResults,
  savedSeatTokens,
  savedSession,
  saveSignIn,
} from "../storage";

/** A request the server refused, with its friendly message. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const session = savedSession();
  if (session) headers.set("Authorization", `Bearer ${session}`);
  if (init.body) headers.set("Content-Type", "application/json");
  const res = await fetch(path, { ...init, headers });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new ApiError(res.status, body?.error ?? "Something went wrong. Try again.");
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  body: JSON.stringify(body),
});

export const listProfiles = () => call<ProfileSummary[]>("/api/profiles");

/** Add yourself to the family and sign this device in. */
/**
 * Add yourself to the family. With `withGuestGames`, the games this phone played as a guest
 * come along: the server moves those of the seats it still holds tokens for, and the solo
 * games played offline are sent as the new profile's. (Off when the phone is shared and
 * those games were someone else's.)
 */
export async function createProfile(name: string, pin: string, withGuestGames = true): Promise<Me> {
  const guestTokens = withGuestGames ? savedSeatTokens() : [];
  const out = await call<SignInResponse>("/api/profiles", json("POST", { name, pin, guestTokens }));
  saveSignIn(out.session, out.me);
  if (withGuestGames) {
    adoptPendingResults(out.me.id);
    void uploadResults();
  }
  return out.me;
}

export async function signIn(profileId: string, pin: string): Promise<Me> {
  const out = await call<SignInResponse>(
    `/api/profiles/${encodeURIComponent(profileId)}/sign-in`,
    json("POST", { pin }),
  );
  saveSignIn(out.session, out.me);
  return out.me;
}

/** Who this device is signed in as; null (and signed out) if the session is gone. */
export async function fetchMe(): Promise<Me | null> {
  if (!savedSession()) return null;
  try {
    return await call<Me>("/api/me");
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) forgetSignIn();
    return null;
  }
}

export const setHidden = (hidden: boolean) => call<Me>("/api/me", json("PATCH", { hidden }));

export async function signOut(): Promise<void> {
  await call<void>("/api/me/session", { method: "DELETE" }).catch(() => undefined);
  forgetSignIn();
}

export const resetPin = (profileId: string) =>
  call<void>(`/api/profiles/${encodeURIComponent(profileId)}/reset-pin`, { method: "POST" });

export function fetchLeaderboard(game: string | null, vs: "family" | "computers") {
  const q = new URLSearchParams({ vs });
  if (game) q.set("game", game);
  return call<LeaderboardResponse>(`/api/leaderboard?${q}`);
}

let uploading: Promise<void> | null = null;
/** A call came while sending: go round once more, for a game queued meanwhile. */
let again = false;
/** A hung request mustn't hold the queue until the page reloads. */
const UPLOAD_TIMEOUT_MS = 15_000;

/**
 * Send the solo games finished on this phone with no network (queued by net/local-room.ts)
 * to the leaderboard: on start-up, when the network comes back, and as each one ends. Only
 * the signed-in person's own games go; the server saves each one once, however often it's
 * sent. One upload at a time: a call while one runs makes it go round again when done.
 */
export function uploadResults(): Promise<void> {
  if (uploading) {
    again = true;
    return uploading;
  }
  uploading = (async () => {
    do {
      again = false;
      await sendPending();
    } while (again);
  })().finally(() => {
    uploading = null;
  });
  return uploading;
}

async function sendPending(): Promise<void> {
  for (const { profileId, ...result } of savedPendingResults()) {
    // Someone else's game waits for them to sign in here again.
    if (!savedSession() || profileId !== savedMe()?.id) continue;
    try {
      await call<void>("/api/results", {
        ...json("POST", result),
        signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
      });
    } catch (e) {
      // Still offline, or signed out: try again later. A 400 never will be saved.
      if (!(e instanceof ApiError) || e.status !== 400) return;
    }
    dropPendingResult(result.clientId);
  }
}
