-- Family profiles, device sessions and finished-game results (M35).
-- Applied in order by `wrangler d1 migrations apply DB` (--local for dev, --remote in CI);
-- applied files are recorded in the database's d1_migrations table. Never edit a file that
-- has been applied: add the next numbered one with `pnpm --filter @fg/server db:new <name>`.

CREATE TABLE IF NOT EXISTS profiles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  pin_hash TEXT, -- NULL after an admin reset: the next sign-in sets a new PIN
  is_admin INTEGER NOT NULL DEFAULT 0,
  hidden INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS profiles_name ON profiles (name COLLATE NOCASE);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES profiles (id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS results (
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
);
CREATE INDEX IF NOT EXISTS results_profile ON results (profile_id, game_id);
