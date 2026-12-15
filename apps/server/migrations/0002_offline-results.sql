-- Results of solo games played on a phone with no network (M45), uploaded later with an id
-- the phone made up. The unique index makes a second upload of the same game do nothing.
-- Additive only: rows from rooms keep client_id NULL (SQLite lets NULLs repeat in a unique
-- index), and code from before this migration never names the column.

ALTER TABLE results ADD COLUMN client_id TEXT;
CREATE UNIQUE INDEX results_client ON results (client_id);
