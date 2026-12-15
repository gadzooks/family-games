import { getGame } from "@fg/games";
import {
  type CreateRoomResponse,
  createProfileSchema,
  type HealthResponse,
  type LeaderboardResponse,
  leaderboardQuerySchema,
  type Me,
  type OfflineResult,
  offlineResultSchema,
  type ProfileSummary,
  parseRoomCode,
  type SignInResponse,
  signInSchema,
  updateMeSchema,
} from "@fg/protocol";
import { type Context, Hono } from "hono";
import {
  claimGuestGames,
  createProfile,
  leaderboard,
  listProfiles,
  profileForSession,
  recordOfflineResult,
  resetPin,
  setHidden,
  signIn,
  signOut,
} from "./accounts";
import { generateRoomCode } from "./ids";

// Hono is a tiny router that runs natively on Workers. `Bindings` types `c.env`.
export const app = new Hono<{ Bindings: Env }>();

app.get("/api/health", (c) =>
  c.json<HealthResponse>({ ok: true, service: "family-games", time: new Date().toISOString() }),
);

app.post("/api/rooms", async (c) => {
  // getByName() returns a stub for the one Durable Object with that name, creating it
  // on first use. claim() is an RPC call into the DO; it fails if the code is taken.
  for (let attempt = 0; attempt < 10; attempt++) {
    const code = generateRoomCode();
    if (await c.env.ROOM.getByName(code).claim(code)) {
      return c.json<CreateRoomResponse>({ code }, 201);
    }
  }
  return c.json({ error: "Could not allocate a room code" }, 503);
});

app.get("/api/rooms/:code", async (c) => {
  const code = parseRoomCode(c.req.param("code"));
  if (!code || !(await c.env.ROOM.getByName(code).exists())) {
    return c.json({ error: "Room not found" }, 404);
  }
  return c.json<CreateRoomResponse>({ code });
});

app.get("/api/rooms/:code/ws", async (c) => {
  const code = parseRoomCode(c.req.param("code"));
  if (!code) return c.text("Room not found", 404);
  if (c.req.header("Upgrade")?.toLowerCase() !== "websocket") {
    return c.text("Expected WebSocket upgrade", 426);
  }
  // Hand the raw upgrade request to the room's DO, which accepts the WebSocket.
  return c.env.ROOM.getByName(code).fetch(c.req.raw);
});

// ---------------------------------------------------------------------------
// Family profiles and the leaderboard (stored in D1, see accounts.ts).
// ---------------------------------------------------------------------------

type Ctx = Context<{ Bindings: Env }>;

/** The device's session, sent as `Authorization: Bearer <session>`. */
function session(c: Ctx): string | null {
  const header = c.req.header("Authorization") ?? "";
  return header.startsWith("Bearer ") ? header.slice(7).trim() || null : null;
}

async function me(c: Ctx): Promise<Me | null> {
  const token = session(c);
  return token ? profileForSession(c.env.DB, token) : null;
}

/** Parse a JSON body with a Zod schema; null if it's missing or doesn't fit. */
async function body<T>(
  c: Ctx,
  schema: { safeParse(v: unknown): { success: true; data: T } | { success: false } },
): Promise<T | null> {
  const parsed = schema.safeParse(await c.req.json().catch(() => null));
  return parsed.success ? parsed.data : null;
}

app.get("/api/profiles", async (c) => c.json<ProfileSummary[]>(await listProfiles(c.env.DB)));

app.post("/api/profiles", async (c) => {
  const req = await body(c, createProfileSchema);
  if (!req) return c.json({ error: "Pick a name and a 4-digit PIN" }, 400);
  const out = await createProfile(c.env.DB, req.name, req.pin);
  if (!out) return c.json({ error: `There's already a ${req.name}` }, 409);
  // The profile is made: its guest games are a bonus, so failing to move them isn't fatal.
  await claimGuestGames(c.env.DB, out.me.id, req.guestTokens ?? []).catch((e) => {
    console.error("Couldn't claim guest games", e);
  });
  return c.json<SignInResponse>(out, 201);
});

app.post("/api/profiles/:id/sign-in", async (c) => {
  const req = await body(c, signInSchema);
  if (!req) return c.json({ error: "A PIN is 4 digits" }, 400);
  const out = await signIn(c.env.DB, c.req.param("id"), req.pin);
  if (out === "missing") return c.json({ error: "No such player" }, 404);
  if (out === "wrong") return c.json({ error: "That PIN isn't right" }, 401);
  return c.json<SignInResponse>(out);
});

/** Admin only: forget someone's PIN. Their next sign-in sets a new one. */
app.post("/api/profiles/:id/reset-pin", async (c) => {
  const admin = await me(c);
  if (!admin?.isAdmin) return c.json({ error: "Only the admin can reset PINs" }, 403);
  if (!(await resetPin(c.env.DB, c.req.param("id")))) {
    return c.json({ error: "No such player" }, 404);
  }
  return c.body(null, 204);
});

app.get("/api/me", async (c) => {
  const who = await me(c);
  return who ? c.json<Me>(who) : c.json({ error: "Not signed in" }, 401);
});

app.patch("/api/me", async (c) => {
  const who = await me(c);
  if (!who) return c.json({ error: "Not signed in" }, 401);
  const req = await body(c, updateMeSchema);
  if (!req) return c.json({ error: "Bad request" }, 400);
  await setHidden(c.env.DB, who.id, req.hidden);
  return c.json<Me>({ ...who, hidden: req.hidden });
});

app.delete("/api/me/session", async (c) => {
  const token = session(c);
  if (token) await signOut(c.env.DB, token);
  return c.body(null, 204);
});

/** An offline game older than this doesn't count (the phone keeps at most 50 anyway). */
const OFFLINE_MAX_AGE_MS = 365 * 24 * 60 * 60_000;

/**
 * Why an offline result can't be saved, or null if it can: a game this server runs with
 * computers, at a table size it allows, that ended within the last year. Anything more is
 * taken on trust: the phone ran the game itself (docs/DECISIONS.md, M45).
 */
function refuseOffline(r: OfflineResult, now: number): string | null {
  const def = getGame(r.gameId);
  if (!def?.bot) return "No such game against computers";
  const seats = r.bots + 1;
  const sizes = def.playerCounts ?? [];
  if (
    seats < def.minPlayers ||
    seats > def.maxPlayers ||
    (sizes.length && !sizes.includes(seats))
  ) {
    return "That game can't be played with that many";
  }
  if (r.finishedAt < now - OFFLINE_MAX_AGE_MS) return "That game is too old to count";
  return null;
}

/** A solo game played on a phone with no network, sent once it's back (M45). */
app.post("/api/results", async (c) => {
  const who = await me(c);
  if (!who) return c.json({ error: "Not signed in" }, 401);
  const req = await body(c, offlineResultSchema);
  if (!req) return c.json({ error: "Bad request" }, 400);
  const now = Date.now();
  const refused = refuseOffline(req, now);
  if (refused) return c.json({ error: refused }, 400);
  // A phone's clock can run fast: a game can't have ended after now.
  await recordOfflineResult(c.env.DB, who.id, {
    ...req,
    finishedAt: Math.min(req.finishedAt, now),
  });
  return c.body(null, 204);
});

app.get("/api/leaderboard", async (c) => {
  const query = leaderboardQuerySchema.safeParse(c.req.query());
  if (!query.success) return c.json({ error: "Bad request" }, 400);
  const viewer = (await me(c))?.id;
  const { game, vs } = query.data;
  const rows = await leaderboard(c.env.DB, {
    vs,
    ...(game ? { game } : {}),
    ...(viewer ? { viewer } : {}),
  });
  return c.json<LeaderboardResponse>({ game: game ?? null, vs, rows });
});
