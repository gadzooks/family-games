// Family profiles, sessions and finished-game results, stored in Cloudflare D1.
//
// D1 is a SQLite database that Cloudflare hosts for us. A Worker (and a Durable Object)
// reaches it through the `DB` binding in wrangler.jsonc: `env.DB.prepare(sql).bind(...)`
// builds a query, and `.first()`, `.all()` or `.run()` sends it. There is no connection to
// open or close. `db.batch([...])` sends several statements in one round trip, run as one
// transaction (all or nothing).
//
// Security is deliberately light (a family app): a 4-digit PIN stops people playing as
// each other by accident, nothing more.

import type { LeaderboardRow, Me, ProfileSummary } from "@fg/protocol";
import type { GameRecord } from "./room";

/**
 * The tables. `IF NOT EXISTS` makes this safe to run on every cold start, so a new
 * database (local dev, tests, the first deploy) sets itself up with no migrations step.
 * A later change to an existing table needs an ALTER here, guarded the same way.
 */
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS profiles (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    pin_hash TEXT,
    is_admin INTEGER NOT NULL DEFAULT 0,
    hidden INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  )`,
  "CREATE UNIQUE INDEX IF NOT EXISTS profiles_name ON profiles (name COLLATE NOCASE)",
  `CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profiles (id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS results (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id TEXT NOT NULL,
    room_code TEXT NOT NULL,
    finished_at INTEGER NOT NULL,
    profile_id TEXT NOT NULL REFERENCES profiles (id) ON DELETE CASCADE,
    won INTEGER NOT NULL,
    score REAL,
    seats INTEGER NOT NULL,
    bots INTEGER NOT NULL,
    bot_level TEXT
  )`,
  "CREATE INDEX IF NOT EXISTS results_profile ON results (profile_id, game_id)",
];

// One setup per Worker instance (isolate). A failed attempt is forgotten so the next
// request tries again.
const ready = new WeakMap<D1Database, Promise<unknown>>();
async function db(d1: D1Database): Promise<D1Database> {
  let p = ready.get(d1);
  if (!p) {
    p = d1.batch(SCHEMA.map((sql) => d1.prepare(sql))).catch((e: unknown) => {
      ready.delete(d1);
      throw e;
    });
    ready.set(d1, p);
  }
  await p;
  return d1;
}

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
export async function listProfiles(d1: D1Database): Promise<ProfileSummary[]> {
  const d = await db(d1);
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
  d1: D1Database,
  name: string,
  pin: string,
): Promise<{ session: string; me: Me } | null> {
  const d = await db(d1);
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
  d1: D1Database,
  profileId: string,
  pin: string,
): Promise<{ session: string; me: Me } | "missing" | "wrong"> {
  const d = await db(d1);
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
export async function profileForSession(d1: D1Database, session: string): Promise<Me | null> {
  const d = await db(d1);
  const row = await d
    .prepare(`SELECT p.* FROM sessions s JOIN profiles p ON p.id = s.profile_id WHERE s.token = ?`)
    .bind(session)
    .first<ProfileRow>();
  return row ? toMe(row) : null;
}

export async function signOut(d1: D1Database, session: string): Promise<void> {
  const d = await db(d1);
  await d.prepare("DELETE FROM sessions WHERE token = ?").bind(session).run();
}

/** Keep (or stop keeping) your scores off everyone else's leaderboard. */
export async function setHidden(d1: D1Database, profileId: string, hidden: boolean): Promise<void> {
  const d = await db(d1);
  await d
    .prepare("UPDATE profiles SET hidden = ? WHERE id = ?")
    .bind(hidden ? 1 : 0, profileId)
    .run();
}

/**
 * Admin only (the caller checks): forget a profile's PIN and sign out all its devices.
 * Their next sign-in sets a new PIN. False if there's no such profile.
 */
export async function resetPin(d1: D1Database, profileId: string): Promise<boolean> {
  const d = await db(d1);
  const [update] = await d.batch([
    d.prepare("UPDATE profiles SET pin_hash = NULL WHERE id = ?").bind(profileId),
    d.prepare("DELETE FROM sessions WHERE profile_id = ?").bind(profileId),
  ]);
  return (update?.meta.changes ?? 0) > 0;
}

/** Save a finished game: one row per signed-in person who played. */
export async function recordGame(d1: D1Database, game: GameRecord, at: number): Promise<void> {
  const d = await db(d1);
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
 * Wins and games played per person, most wins first. Hidden profiles are left out, except
 * the viewer's own row (marked `hidden`), so you can still see how you're doing.
 */
export async function leaderboard(
  d1: D1Database,
  opts: { game?: string; vs: "family" | "computers"; viewer?: string },
): Promise<LeaderboardRow[]> {
  const d = await db(d1);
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
