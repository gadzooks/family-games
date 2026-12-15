# Testing

How this repo is tested: what each kind of test owns, and what to run when. Each fact is
checked **once, at the cheapest layer that can see it**. Games are played by calling the
code directly, never through a browser. The browser suite is a minimal functional smoke
test.

## Layers

| Layer | Where | Owns | Time |
|---|---|---|---|
| **Game rules** | `packages/games/*/src/<game>.test.ts` | Dealing, legal moves, scoring, round and game end, every rule edge case. Uses the seeded `createTestCtx`. | ms |
| **Bots** | `packages/games/*/src/bot.test.ts` | Bots only make legal moves, play whole games to the end (many seeds), and the Easy < Medium < Hard ladder holds. | < 1 s per game |
| **Room simulations** | `packages/room/src/room.test.ts` | The room's pure functions (`join`, `start`, `act`, `botStep`, `rematch`, `stateFor`…). Seats, host, spectators and "can't be watched", seat caps, bots, pace, house options. One table-driven test plays **every game to the end through the room**: turns, bots, rounds, game over, `seq` only rising, secrets hidden, rematch. | ms |
| **Protocol e2e** | `apps/server/e2e/*.e2e.test.ts` (real Worker and Durable Object in workerd, WebSocket clients, no browser) | Per game: every phone gets the same `seq`, open games show everyone the same view, secret hands stay secret (and no tokens leak), late joiners watch or are refused, a dropped phone reconnects by token to the same seat, and computers play a round through DO alarms (`BOT_PACE=0`). Shared client in `e2e/client.ts`. `accounts.e2e.test.ts`: profiles, PINs, admin reset, private scores and a real game reaching the leaderboard, on a local D1. | seconds |
| **Component tests** | `apps/web/src/games/*/index.test.tsx`, `apps/web/src/routes/room.test.tsx` (happy-dom + Testing Library) | Each game screen, rendered from a real `viewFor()` state (`src/test/render-game.tsx`): what glows, what a tap or double-tap sends, Quick play, read-only sends nothing, confirm steps, pop-ups, timers (fake clock). The room screen with a stubbed store: lobby and seat limits, house rules, join errors, view-as and watching, Play again and "Start ⟨game⟩?", Solo play seating computers, the solo 🤖 menu (level, restart). | ms |
| **Web logic** | `apps/web/src/**/*.test.ts` | Pure UI helpers: storage, which cells glow, event and banner text, score-card logic. | ms |
| **Architecture** | `apps/server/e2e/architecture.test.ts` (reads source files, no runtime) | CLAUDE.md's rules: `packages/*` have no `Math.random`/`Date.now`/`new Date` no Cloudflare, React, Node, Hono or Zustand imports, and no browser globals; `apps/server` imports games only via `@fg/games`; the registry, `@fg/games`' dependencies and `packages/games/*` agree; file-size limits; `localStorage` only in `storage.ts`; boards take quick play from props. | ms |
| **Browser smoke** | `apps/web/e2e/smoke.browser.ts` (Playwright, iPhone-sized Chromium, real dev servers) | One functional test per game: the game starts, a real tap makes a move, and the move comes back from the server (to the other phones, if there are any). Qwixx also checks that a reload keeps the seat. | ~10 s for all |

Before adding a test, ask: *would this assertion still mean something with no browser?*
If it would, it belongs in a lower layer. In practice it nearly always does.

## Rules for browser tests

1. **Functional only, one per game.** The test starts a game, makes one real move and
   checks that the server took it. Don't test animations, layout, dialogs, keys or
   settings here. Those are component tests or not tested at all.
2. **Stop as soon as the move is back.** Never play on to reach a later state. A state
   deep in a game is reached in a room simulation or a component test instead.
3. **Use the shared helpers** in `apps/web/e2e/helpers.ts`: `phone`, `room`, `playNow`
   and `doubleTap`. Pass `{ seen: [gameId], fast: true }` so returning-player phones
   skip the walkthrough and computers hurry.
4. **Don't rig the deal.** The server has no test hooks. Act on whatever comes up.

## Writing component tests

- Start the file with `// @vitest-environment happy-dom`.
- Build the state with `new Table(game, seats(n), seed)`, then `act(...)` or
  `playUntil(...)` (the active player moves like an Easy bot). Render with
  `renderGame(Board, table, { me, quickPlay, readOnly })`. Assert on `actions()`, which
  lists the moves the screen sent. After the table moves on, call `update()`.
- When a test needs a particular deal (a Jack in hand, nothing to play), loop over seeds
  until `playUntil` reaches it, instead of hand-building a state.

## Speed knobs (test-only, no effect for the family)

| Knob | Where | Effect |
|---|---|---|
| `BOT_PACE` | Worker var: `wrangler dev --var BOT_PACE:0.05` (dev script), `BOT_PACE: "0"` in protocol e2e | Replaces the 0.25 "fast computers" scale. Deployed Workers don't set it. |
| `fg:fast-bots` | localStorage, set by `helpers.phone({ fast: true })` | Asks the server to hurry the computers. Every person at the table must have it on. |
| `showScale()` | `apps/web/src/storage.ts` | 0.1 under `navigator.webdriver` for holds that make you wait, such as 5-3-2's last trick before the score card. `fg:show-scale` overrides it. |
| `undoDelayMs()` | `apps/web/src/storage.ts` | The Undo bar is 0 ms under webdriver. `fg:undo-ms` overrides it. |
| `gameIntros()` | `apps/web/src/storage.ts` | The start-of-game show is off under webdriver unless `fg:intros` = "1". |

Locally Playwright runs 4 workers with no retries, so failures show at once. CI uses the
default worker count and 2 retries, because staging is a real network.

## What to run when

| When | Command |
|---|---|
| While working | `pnpm test` (everything except the browser, about 15 s) |
| Before declaring a milestone done | `pnpm lint && pnpm typecheck && pnpm test` |
| After touching the app's wiring (socket, store, routes) | `pnpm test:browser` |
| CI on every push and PR | lint, typecheck, `pnpm test`, build |
| CI on `master` | deploy to staging, run `pnpm test:browser` against it, then deploy to production |
| CI on PRs | also `pnpm test:browser` against local dev servers, then the PR merges itself (unless it's a draft) |

## Adding a game: test checklist

1. **Rules** (`<game>.test.ts`): setup and deal, every legal and illegal move, scoring,
   round and game end, the view hides secrets, and the options schema.
2. **Bot** (`bot.test.ts`): bots only act on their turn, play many seeded games to the
   end without an illegal move, and the levels are ordered.
3. **Registry** (`registry.test.ts`): the game is registered. With that, the room
   simulation in `room.test.ts` plays it to the end automatically.
4. **Protocol e2e**: add a row to `CASES` in `apps/server/e2e/games.e2e.test.ts`. If
   its moves aren't covered by `candidateMoves` in `e2e/client.ts`, add them there.
5. **Component test** (`apps/web/src/games/<game>/index.test.tsx`): each thing a player
   taps sends the right move, plus confirm steps, pop-ups, Quick play and read-only.
6. **Browser smoke**: one test in `smoke.browser.ts` that starts the game and makes one
   real move.
