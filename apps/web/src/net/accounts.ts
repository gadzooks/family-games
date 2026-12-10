// Family profiles and the leaderboard over HTTP (see apps/server/src/app.ts).
import type { LeaderboardResponse, Me, ProfileSummary, SignInResponse } from "@fg/protocol";
import { forgetSignIn, savedSession, saveSignIn } from "../storage";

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
export async function createProfile(name: string, pin: string): Promise<Me> {
  const out = await call<SignInResponse>("/api/profiles", json("POST", { name, pin }));
  saveSignIn(out.session, out.me);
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
