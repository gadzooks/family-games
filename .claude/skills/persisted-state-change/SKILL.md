---
name: persisted-state-change
description: Safely change anything that outlives a deploy — the room's RoomState, a game's State type, or the D1 schema (profiles, sessions, results). Use before adding, renaming or removing a field in RoomState or a GameDefinition's State, or when adding a table/column or writing a D1 migration.
---

# Changing persisted state

Three things are stored and survive a deploy. New code must cope with what old code saved.

## 1. `RoomState` (Durable Object storage)

`apps/server/src/game-room.ts` saves the whole `RoomState` (`apps/server/src/room.ts`)
under the key `"room"` and loads it on wake-up. A room created before your deploy is
loaded by your new code.

- Add new fields as **optional**, with a default where it's read (existing examples:
  `spectators?`, `chat?`, `botLevel?` and their `?? []` / `?? "medium"`).
- Never rename or change the meaning of a field in place: add a new one and read both.
- Anything secret (`token`, `profileId`) must stay out of `publicRoom()` / `stateFor()`.
- Test the old shape: a `room.test.ts` case that loads a room without the field.

## 2. A game's `State` (inside `RoomState.game.state`)

A game in progress during a deploy keeps its saved state, and the new `apply`, `viewFor`
and `activePlayers` get called on it.

- Prefer optional fields with defaults read in the rules.
- If the shape must change incompatibly, say so to the user before shipping: an
  in-progress game of that type may break until it is restarted. (Backlog: a
  `stateVersion` that sends mismatched games back to the lobby, M37 in `docs/PLAN.md`.)
- Client views (`viewFor` output) change with the web app at the same deploy, but an open
  tab runs old JS until reloaded: keep new view fields optional for the web code too.

## 3. D1 schema (`apps/server/migrations/`)

Use wrangler's migrations, never `CREATE … IF NOT EXISTS` in app code.

- `pnpm --filter @fg/server db:new <name>` creates the next numbered file. Never edit a
  migration that has been applied anywhere.
- CI applies migrations **after** `wrangler deploy`, so for a few seconds new code meets the
  old schema. Keep migrations **additive** (new tables, new nullable or defaulted columns);
  code must work before and after.
- Update the queries in `apps/server/src/accounts.ts`, the HTTP schemas in
  `packages/protocol/src/accounts.ts`, and cover it in
  `apps/server/e2e/accounts.e2e.test.ts` (the harness applies migrations itself).
- Locally: `pnpm --filter @fg/server db:migrate:local` (`pnpm dev` runs it too).

Record the change in `docs/DECISIONS.md`.
