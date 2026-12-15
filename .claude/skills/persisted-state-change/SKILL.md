---
name: persisted-state-change
description: Safely change anything that outlives a deploy — the room's RoomState, a game's State type, or the D1 schema (profiles, sessions, results). Use before adding, renaming or removing a field in RoomState or a GameDefinition's State, or when adding a table/column or writing a D1 migration.
---

# Changing persisted state

Three things are stored and survive a deploy. New code must cope with what old code saved.

## 1. `RoomState` (Durable Object storage)

`apps/server/src/game-room.ts` saves the whole `RoomState` (`packages/room/src/room.ts`)
under the key `"room"` and loads it through `loadRoom()`. A room created before your
deploy is loaded by your new code. The phone's own solo room (`apps/web/src/net/local-room.ts`,
localStorage `fg:local-room`) is a saved `RoomState` too, loaded through the same `loadRoom()`.
Its queued results (`fg:pending-results`) follow `offlineResultSchema` in `@fg/protocol`:
a phone may upload one saved by an older app, so change that schema additively too.

- A new field: make it required in `RoomState`, set it in `createRoom()`, bump
  `ROOM_VERSION`, add it to `SavedRoom`'s optional fields, and fill it in inside
  `loadRoom()`. Never sprinkle `?? default` through the room code instead.
- Never rename or change the meaning of a field in place: add a new one and convert the
  old one in `loadRoom()`.
- Anything secret (`token`, `profileId`) must stay out of `publicRoom()` / `stateFor()`.
- Add a case to the `loadRoom` tests in `room.test.ts` that loads the old shape.

## 2. A game's `State` (inside `RoomState.game.state`)

A game in progress during a deploy keeps its saved state, and the new `apply`, `viewFor`
and `activePlayers` get called on it.

- Prefer optional fields with defaults read in the rules: then nothing else is needed.
- If the shape must change in a way the new rules can't read, bump the game's
  `stateVersion` (absent = 0). `loadRoom()` sends rooms with an older saved game back to
  the lobby (everyone keeps their seat). Tell the user that games in progress will end.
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
