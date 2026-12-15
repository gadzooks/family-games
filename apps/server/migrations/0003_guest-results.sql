-- Games finished by guests (M46), kept so the guest can claim them when they make a
-- profile: their phone sends the seat tokens it holds, and the matching rows move into
-- `results`. A seat token is a credential, so only its SHA-256 is stored. Rows a guest
-- never claims are deleted after 31 days (phones forget seat tokens after 30).
-- Additive only: a new table that code from before this migration never touches.

CREATE TABLE guest_results (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token_hash TEXT NOT NULL,
  game_id TEXT NOT NULL,
  room_code TEXT NOT NULL,
  finished_at INTEGER NOT NULL,
  won INTEGER NOT NULL,
  score REAL,
  seats INTEGER NOT NULL,
  bots INTEGER NOT NULL,
  bot_level TEXT
);
CREATE INDEX guest_results_token ON guest_results (token_hash);
