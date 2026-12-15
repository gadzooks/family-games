// Family profiles, sessions and finished-game results, stored in Cloudflare D1.
//
// D1 is a SQLite database that Cloudflare hosts for us. A Worker (and a Durable Object)
// reaches it through the `DB` binding in wrangler.jsonc: `env.DB.prepare(sql).bind(...)`
// builds a query, and `.first()`, `.all()` or `.run()` sends it. There is no connection to
// open or close. `db.batch([...])` sends several statements in one round trip, run as one
// transaction (all or nothing).
//
// The tables are defined in ../migrations/*.sql and applied with wrangler's built-in D1
// migrations (`pnpm dev` applies them locally; CI applies them to Cloudflare on deploy).
//
// Security is deliberately light (a family app): a 4-digit PIN stops people playing as
// each other by accident, nothing more.

import type { LeaderboardRow, Me, OfflineResult, ProfileSummary } from "@fg/protocol";
import type { GameRecord } from "@fg/room";

/** A PIN is only ever stored hashed (SHA-256 of profile id + PIN, via Web Crypto). */
async function hashPin(profileId: string, pin: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${profileId}:${pin}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

interface ProfileRow {
  id: string;
  name: string;
  pin_hash: string | null;
  is_admin: number;
  hidden: number;
}

const toMe = (p: ProfileRow): Me => ({
  id: p.id,
  name: p.name,
  hidden: p.hidden === 1,
  isAdmin: p.is_admin === 1,
});

async function newSession(d: D1Database, profileId: string): Promise<string> {
  const token = crypto.randomUUID();
  await d
    .prepare("INSERT INTO sessions (token, profile_id, created_at) VALUES (?, ?, ?)")
    .bind(token, profileId, Date.now())
    .run();
  return token;
}

/** Everyone in the family, for the "Who's playing?" picker. */
export async function listProfiles(d: D1Database): Promise<ProfileSummary[]> {
  const { results } = await d
    .prepare("SELECT id, name, pin_hash FROM profiles ORDER BY name COLLATE NOCASE")
    .all<Pick<ProfileRow, "id" | "name" | "pin_hash">>();
  return results.map((p) => ({ id: p.id, name: p.name, needsPin: p.pin_hash === null }));
}

/**
 * Add a profile and sign this device in. The very first profile is the admin (the person
 * who set the app up). Null if the name is taken.
 */
export async function createProfile(
  d: D1Database,
  name: string,
  pin: string,
): Promise<{ session: string; me: Me } | null> {
  const id = crypto.randomUUID().slice(0, 8);
  const pinHash = await hashPin(id, pin);
  // INSERT … SELECT makes "first one is admin" a single atomic statement.
  const inserted = await d
    .prepare(
      `INSERT INTO profiles (id, name, pin_hash, is_admin, hidden, created_at)
       SELECT ?, ?, ?, NOT EXISTS (SELECT 1 FROM profiles), 0, ?
       WHERE NOT EXISTS (SELECT 1 FROM profiles WHERE name = ? COLLATE NOCASE)`,
    )
    .bind(id, name, pinHash, Date.now(), name)
    .run();
  if (inserted.meta.changes === 0) return null;
  const row = await d.prepare("SELECT * FROM profiles WHERE id = ?").bind(id).first<ProfileRow>();
  if (!row) return null;
  return { session: await newSession(d, id), me: toMe(row) };
}

/**
 * Sign in with a PIN. After an admin reset (no PIN stored) the PIN given becomes the new
 * one. "missing": no such profile; "wrong": the PIN doesn't match.
 */
export async function signIn(
  d: D1Database,
  profileId: string,
  pin: string,
): Promise<{ session: string; me: Me } | "missing" | "wrong"> {
  const row = await d
    .prepare("SELECT * FROM profiles WHERE id = ?")
    .bind(profileId)
    .first<ProfileRow>();
  if (!row) return "missing";
  const pinHash = await hashPin(row.id, pin);
  if (row.pin_hash === null) {
    await d.prepare("UPDATE profiles SET pin_hash = ? WHERE id = ?").bind(pinHash, row.id).run();
  } else if (row.pin_hash !== pinHash) {
    return "wrong";
  }
  return { session: await newSession(d, row.id), me: toMe(row) };
}

/** The profile a session belongs to, or null (unknown, or signed out by a PIN reset). */
export async function profileForSession(d: D1Database, session: string): Promise<Me | null> {
  const row = await d
    .prepare(`SELECT p.* FROM sessions s JOIN profiles p ON p.id = s.profile_id WHERE s.token = ?`)
    .bind(session)
    .first<ProfileRow>();
  return row ? toMe(row) : null;
}

export async function signOut(d: D1Database, session: string): Promise<void> {
  await d.prepare("DELETE FROM sessions WHERE token = ?").bind(session).run();
}

/** Keep (or stop keeping) your scores off everyone else's leaderboard. */
export async function setHidden(d: D1Database, profileId: string, hidden: boolean): Promise<void> {
  await d
    .prepare("UPDATE profiles SET hidden = ? WHERE id = ?")
    .bind(hidden ? 1 : 0, profileId)
    .run();
}

/**
 * Admin only (the caller checks): forget a profile's PIN and sign out all its devices.
 * Their next sign-in sets a new PIN. False if there's no such profile.
 */
export async function resetPin(d: D1Database, profileId: string): Promise<boolean> {
  const [update] = await d.batch([
    d.prepare("UPDATE profiles SET pin_hash = NULL WHERE id = ?").bind(profileId),
    d.prepare("DELETE FROM sessions WHERE profile_id = ?").bind(profileId),
  ]);
  return (update?.meta.changes ?? 0) > 0;
}

/** Save a finished game: one row per signed-in person who played. */
export async function recordGame(d: D1Database, game: GameRecord, at: number): Promise<void> {
  const insert = d.prepare(
    `INSERT INTO results
       (game_id, room_code, finished_at, profile_id, won, score, seats, bots, bot_level)
     SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM profiles WHERE id = ?)`,
  );
  await d.batch(
    game.players.map((p) =>
      insert.bind(
        game.gameId,
        game.roomCode,
        at,
        p.profileId,
        p.won ? 1 : 0,
        p.score,
        game.seats,
        game.bots,
        game.botLevel,
        p.profileId,
      ),
    ),
  );
}

/**
 * Save a solo game played on a phone with no network (POST /api/results; the route checks
 * it). One row, for the signed-in person; the same `clientId` again saves nothing.
 */
export async function recordOfflineResult(
  d: D1Database,
  profileId: string,
  r: OfflineResult,
): Promise<void> {
  await d
    .prepare(
      `INSERT OR IGNORE INTO results
         (game_id, room_code, finished_at, profile_id, won, score, seats, bots, bot_level, client_id)
       VALUES (?, 'SOLO', ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      r.gameId,
      r.finishedAt,
      profileId,
      r.won ? 1 : 0,
      r.score,
      r.bots + 1,
      r.bots,
      r.botLevel,
      r.clientId,
    )
    .run();
}

/**
 * Wins and games played per person, most wins first. Hidden profiles are left out, except
 * the viewer's own row (marked `hidden`), so you can still see how you're doing.
 */
export async function leaderboard(
  d: D1Database,
  opts: { game?: string; vs: "family" | "computers"; viewer?: string },
): Promise<LeaderboardRow[]> {
  const { results } = await d
    .prepare(
      `SELECT p.id AS profileId, p.name AS name, p.hidden AS hidden,
              COUNT(*) AS played, SUM(r.won) AS wins
         FROM results r JOIN profiles p ON p.id = r.profile_id
        WHERE (?1 IS NULL OR r.game_id = ?1)
          AND (CASE WHEN ?2 = 'computers' THEN r.bots > 0 ELSE r.bots = 0 END)
          AND (p.hidden = 0 OR p.id = ?3)
        GROUP BY p.id
        ORDER BY wins DESC, played ASC, p.name COLLATE NOCASE`,
    )
    .bind(opts.game ?? null, opts.vs, opts.viewer ?? null)
    .all<{ profileId: string; name: string; hidden: number; played: number; wins: number }>();
  return results.map(({ hidden, ...row }) => (hidden ? { ...row, hidden: true } : row));
}
