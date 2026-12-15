# CLAUDE.md

Online multiplayer board games for family play (players in Pune, India and Seattle, USA).
Games: **Qwixx**, **Badam Saat**, **5-3-2**, **Mendicot**, **Saripat**, **Connect 5**, and **tic-tac-toe** (the warm-up that proved the architecture).

Full spec and milestones: **`docs/PLAN.md`** — read it before starting any work.
High-level architecture (packages, data flow, DO glue, adding a game): **`docs/ARCHITECTURE.md`**.
Test strategy (what each kind of test owns, browser-test rules): **`docs/TESTING.md`**.

## How to work in this repo

- Work **one milestone at a time** from `docs/PLAN.md`. When a milestone's acceptance criteria pass, stop, summarize what changed, and wait for review before starting the next one.
- Keep a short running log of decisions in `docs/DECISIONS.md` (date, decision, why).
- Keep `docs/ARCHITECTURE.md` current when packages, data flow or cross-cutting mechanisms change.
- Prefer small, readable code over clever abstractions. This is also a learning project — add brief comments where a Cloudflare / Durable Object / WebSocket concept is non-obvious.
- Do not add dependencies beyond the stack below without asking.
- Project skills in `.claude/skills/`: `add-game` (new game, milestone by milestone), `finish-milestone` (checks, docs, a simplification pass, `/code-review`, one commit, then stop for review), `persisted-state-change` (RoomState, a game's State, or D1 schema).
- The architecture rules below are enforced by `apps/server/e2e/architecture.test.ts` (part of `pnpm test`).
- Tests follow `docs/TESTING.md`. Play games by calling code, never through a browser. Rules and bots go in the game package, whole games through the room in `room.test.ts`, sync, secrets and reconnects in the WebSocket e2e tests (`apps/server/e2e`), and what a screen shows and sends in component tests (`*.test.tsx`). The browser suite is one functional smoke test per game (start, one real move). Don't add browser tests beyond that.

## Stack (do not substitute without asking)

- TypeScript (strict) everywhere, ESM only
- pnpm workspaces + Turborepo
- Biome (lint + format), jscpd (copy detection) and knip (unused exports, files and dependencies), both run by `pnpm lint`
- Vitest (unit tests)
- Zod (runtime validation of every inbound WebSocket message)
- Server: Cloudflare Workers + Durable Objects (SQLite-backed, WebSocket Hibernation API), Wrangler, Hono for HTTP routes
- Web: React + Vite + Tailwind CSS + Zustand + React Router
- Later: Expo (React Native) for iOS — must be able to reuse `packages/*` unchanged

## Architecture rules (important)

1. **Game rules are pure.** `packages/games/*` must not import anything from Cloudflare, React, the DOM, or Node. No `Math.random`, no `Date.now` — randomness and time come in via the `ctx` argument.
2. **Server is authoritative.** Clients send *intents* (actions); the server validates with the game definition and broadcasts the resulting state. Clients never compute dice or decide legality on their own (they may use `validate()` only to grey out UI). The one exception is solo play with no network, where the phone runs `@fg/room` itself (`apps/web/src/net/local-room.ts`): in a game against computers only the player could be cheated.
3. **The room layer is game-agnostic.** `packages/room` (the pure room logic) and `apps/server` must not import a specific game except through the game registry (`packages/games/registry.ts`).
4. **Full-state sync.** Server sends the full per-player view plus a monotonically increasing `seq` on every change. No diffs. The client keeps only snapshots newer than the one it holds.
5. All inbound messages are parsed with the Zod schemas in `packages/protocol`. Reject anything that fails.

## Design rules (from the 2026-12-10 architecture review)

These are the habits that let the code drift before. The ones marked (enforced) are checked by `apps/server/e2e/architecture.test.ts`, or by jscpd in `pnpm lint` for copies.

- **Extract on the second copy.** Before copying code from another game, move it into a shared place: `packages/cards` or `packages/engine` for rules helpers, `apps/web/src/games/shared/` or `hooks/` for UI. Share only what's truly identical, and pass the differences in as parameters. (enforced: `pnpm lint` runs jscpd, which fails on any copy not in `.jscpd-baseline.json`)
- **Per-game data lives with the game.** Rules-side hooks go on its `GameDefinition`. Web-side things go on its `GameUi` (`games/<game>/ui.ts`). Never add a map keyed by a game id elsewhere; `Record<GameId, …>` in a registry is the only exception.
- **The server never looks inside a game's state.** If the room needs to know something about a game (pacing, rounds, versions), add an optional `GameDefinition` hook.
- **Game code can fail; the room can't.** The room calls game code only through `guarded()` / `attempt()`. In the DO, everything that runs game code or can throw happens before `save()`, and nothing after the save may throw.
- **Anything saved outlives a deploy.** Changing `RoomState`, a game's `State` or the D1 schema goes through the `persisted-state-change` skill.
- **Boards get everything through `GameProps`**, such as `quickPlay` (enforced) and `readOnly`. They don't read global settings themselves.
- **Only `apps/web/src/storage.ts` touches `localStorage`** (enforced), through its typed `KEYS` table.
- **Split, don't grow.** Files in `apps/web/src` stay at or under 500 lines, everything else at or under 700 (enforced). Split by component or concern into a folder, as `routes/room/` does.
- **Declare once.** A list that drives behaviour and is also shown to people (keyboard shortcuts, house rules) is one value that both read (`GameKeys`, `GameUi.options`).

## Commands

```bash
pnpm install          # install everything
pnpm dev              # run server (wrangler dev) + web (vite) together
pnpm test             # vitest across all packages
pnpm test:browser     # Playwright smoke test, one real move per game (starts/reuses dev servers; BASE_URL=… to target a deploy)
pnpm lint             # biome check, then jscpd (fails on a new copied block), then knip (fails on an unused export, file or dependency)
pnpm dupes:baseline   # rewrite .jscpd-baseline.json — only after removing copies, never to let a new one in
pnpm typecheck        # tsc --noEmit across all packages
pnpm build            # build all
pnpm run deploy       # build web, then wrangler deploy (serves web as static assets). NB: bare `pnpm deploy` is a pnpm built-in
pnpm --filter @fg/server db:new <name>     # new D1 migration file in apps/server/migrations/ (never edit applied ones)
pnpm --filter @fg/server db:migrate:local  # apply D1 migrations to the local dev database (pnpm dev does this)
```

Before declaring any milestone done: `pnpm lint && pnpm typecheck && pnpm test` must pass.
CI (`.github/workflows/ci.yml`) runs the same checks on every PR/push. A PR that passes them and the browser tests **merges itself** and its branch is deleted (open it as a draft to hold it). Green pushes to `master` auto-deploy.

## Conventions

- File names: kebab-case. Types/interfaces: PascalCase. No default exports except React route components.
- Each game package exports a single `GameDefinition` object as a named export (e.g. `export const qwixx`).
- Tests live next to source as `*.test.ts`.
- Commit messages: conventional commits (`feat:`, `fix:`, `chore:`, `test:`, `docs:`).
