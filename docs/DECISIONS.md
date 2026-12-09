# Decisions

| date | decision | why |
|------|----------|-----|
| 2026-11-27 | Workspace packages export `.ts` source directly; no per-package build. | Vite and Wrangler (esbuild) both bundle TS, and Expo/Metro can too. Avoids a watch/build step in dev. |
| 2026-11-27 | `@fg/games` lives at `packages/games` (with `registry.ts`), and individual games are nested workspace packages under `packages/games/*`. | Matches the layout in PLAN.md. |
| 2026-11-27 | `pnpm dev` = `turbo run dev` (persistent tasks in parallel) — no `concurrently`. | Turbo is already in the stack; no extra dependency. |
| 2026-11-27 | Worker types come from `wrangler types` (`worker-configuration.d.ts`, committed) instead of `@cloudflare/workers-types`. | Current Cloudflare recommendation; types match the compat date and bindings. |
| 2026-11-27 | `assets.run_worker_first: ["/api/*"]` in wrangler config. | With SPA fallback on, guarantees `/api/*` always reaches the Worker. |
| 2026-11-27 | Server `dev` script does `mkdir -p ../web/dist` first. | Wrangler refuses to start if the assets directory doesn't exist (fresh clone, before any build). |
| 2026-11-27 | Biome: 2-space indent, line width 100; ignores `*.md` and the generated `worker-configuration.d.ts`. | Biome's markdown formatter rewrote the hand-written docs; generated file shouldn't be linted. |
| 2026-11-27 | Using latest majors: TypeScript 7, Vitest 5, Vite 8, Tailwind 4, React 19, pnpm 12. | Fresh project; no reason to start on older versions. Tailwind 4 uses the `@tailwindcss/vite` plugin (no config file). |
| 2026-11-27 | pnpm `allowBuilds` approves only `esbuild` and `workerd` install scripts. | pnpm blocks dependency build scripts by default; these two need native binaries. |
| 2026-11-27 | Deferred adding zod, zustand, react-router until the milestone that uses them. | Keep M0 minimal; they're all in the approved stack. |
| 2026-11-27 | Tic-tac-toe: seat order decides who moves first (`players[0]` is X); no randomness. | Deterministic and simple; the room layer controls seat order (and can alternate it on rematch). |
| 2026-11-27 | Tic-tac-toe draw → `result().winners = []`. | A draw isn't a shared win; Qwixx ties (equal top score) will still list every tied player. |
| 2026-11-27 | `AnyGameDefinition = GameDefinition<any, any, any, any>` for the registry/room layer. | Lets the game-agnostic server hold any game; members use method syntax so concrete games are assignable. |
| 2026-11-27 | Registry exposes `getGame(id)` / `isGameId(id)` using `Object.hasOwn`. | Ids come from untrusted client messages; `"toString" in games` would otherwise be true. |
| 2026-11-27 | Engine adds `createTestCtx(seed, now)` alongside `createSeededRandom` / `rollDie`. | Every game test needs a ctx; one-liner instead of repeating it. |
| 2026-11-27 | `@fg/games` has a `vitest.config.ts` limiting tests to `*.test.ts` at its root. | Nested game packages live under it and run their own tests; avoids running them twice. |
| 2026-11-27 | Room codes: 4 letters from A–Z minus I/O (24⁴ ≈ 330k). `POST /api/rooms` claims a code via DO RPC (`claim()`), retrying on collision. | Short enough to read out over the phone; the claim step means a code is never silently shared by two rooms, and sockets to unclaimed codes get 404. |
| 2026-11-27 | Room logic lives in `apps/server/src/room.ts` as pure functions (`join`, `start`, `act`, `setConnected`, `stateFor`); `game-room.ts` is thin DO glue. | Unit-testable in plain Node without the Workers runtime. |
| 2026-11-27 | New players may only join in the lobby; a seat is reclaimed by token at any time. `start` seats only currently-connected players. | No spectators in MVP; a player who closed their tab in the lobby shouldn't block starting. |
| 2026-11-27 | Host is fixed to the first joiner for now. | Simple. Open issue for M7: if the host leaves for good, nobody can start a game. |
| 2026-11-27 | `start.options` is accepted by the schema but not passed to `setup()` yet. | Unvalidated client input shouldn't reach game code; revisit when a game needs options (add an `optionsSchema`). |
| 2026-11-27 | `chat` / `rematch` are parsed but answered with `NOT_IMPLEMENTED`. After a game is over, the host can `start` again. | They belong to M7; `start` after `over` already gives a rematch path. |
| 2026-11-27 | `webSocketClose` explicitly calls `ws.close()`. | With the Hibernation API the DO must answer the client's close frame; otherwise clients wait ~10s for the close handshake. |
| 2026-11-27 | E2E test (`apps/server/e2e/`) boots the Worker with Wrangler's `unstable_startWorker` and plays tic-tac-toe with two WebSocket clients; it runs as part of `pnpm test` (~1s). | Same local runtime as `wrangler dev` with no extra dependency. Its own tsconfig because it runs in Node, not Workers. |
| 2026-11-27 | Server message types are plain TS types (no Zod); only client→server messages have schemas. | The server is trusted; CLAUDE.md requires validating inbound messages. |
| 2026-11-27 | Added `GET /api/rooms/:code` (DO RPC `exists()`). The Room screen checks it before opening a socket. | Browsers hide WebSocket HTTP status codes, so a 404 on upgrade is indistinguishable from a network error; this gives a clear "Room not found". |
| 2026-11-27 | Keep-alive: client sends raw `"ping"` every 25s; the DO answers via `setWebSocketAutoResponse` (no wake-up). Client force-reconnects after 60s of silence. | Mobile networks and proxies drop idle sockets silently; auto-response keeps hibernation free. |
| 2026-11-27 | Reconnect: exponential backoff (500ms → 30s cap) with equal jitter, plus immediate retry on `online` / tab becoming visible. | Phones suspend background tabs; returning to the tab should reconnect at once. |
| 2026-11-27 | Seat token in `localStorage` keyed by room code (per PLAN). Two tabs in the same browser profile are the same player. | Survives refresh and closing the tab. Testing two players locally needs a second profile / incognito. |
| 2026-11-27 | `GameProps` adds `gamePlayers`, `players` and `canAct` to the planned `{ view, me, activePlayers, sendAction }`. | Games need names for display, and must disable controls while disconnected (intents aren't queued). |
| 2026-11-27 | Intents sent while disconnected are dropped, not queued. | The server state may have moved on; the fresh snapshot after reconnect is the truth. |
| 2026-11-27 | Design tokens in Tailwind v4 `@theme` (paper/ink/sun/berry/lake/leaf; `ui-rounded` display font). No web fonts. | Warm, legible, fast on phones; SF Pro Rounded on iOS with system fallbacks elsewhere. |
| 2026-11-27 | Biome `css.parser.tailwindDirectives: true`. | Needed for Tailwind v4's `@theme`. |
| 2026-11-27 | Deploy script is `pnpm run deploy` (CLAUDE.md updated). | Bare `pnpm deploy` is a pnpm built-in ("deploy a workspace package") and never runs our script. |
| 2026-11-27 | Added `pnpm preview`: production web build served by `wrangler dev` alone on :8787. | Exercises the exact prod routing (static assets + SPA fallback + `run_worker_first`) locally before deploying. |
| 2026-11-27 | Workers Logs enabled (`observability.enabled`). No `locationHint` for rooms. | Free-tier logs help debug family sessions. Without a hint, a DO is placed near whoever creates the room — fine for both Pune and Seattle hosts. |
| 2026-11-27 | Did not deploy with `wrangler deploy --temporary` (anonymous preview account). | The app should live in the owner's Cloudflare account; that needs an interactive `wrangler login`. |
| 2026-11-27 | Qwixx: `dice` is `null` before the first roll (PLAN sketch had it always set). Seat order decides the first roller. | No fake dice values on screen before anyone rolls; no randomness in setup. |
| 2026-11-27 | Qwixx: a color-phase mark ends the turn at once; color-phase locks apply immediately; white-phase locks are queued in `pendingLocks` and applied when the last player submits. | Matches PLAN §8.2; several players can lock the same row on one white roll. |
| 2026-11-27 | Qwixx: the end-of-game check runs only after the color phase, even if two rows were locked in the white phase. | PLAN: "after the current roll is fully resolved". |
| 2026-11-27 | Qwixx exports pure helpers (`markProblem`, `whiteSum`, `colorSum`, `scoreSheet`, `ROW_NUMBERS`…) alongside the definition. | The UI needs them for highlighting and live scores; still validation-only on the client. |
| 2026-11-27 | Game packages get no DOM/Node lib types (so no `structuredClone` in their tests). | Keeps "game rules are pure" enforced by the compiler. |
| 2026-11-27 | Qwixx UI: tapping a highlighted cell *is* the move; the client derives each cell's action from `validate()` (`legalCells`). In the color phase, if both white dice give the same number, white die 0 is used. | No separate "pick a die" step on a small phone screen. |
| 2026-11-27 | Qwixx: other players' sheets are collapsible `<details>` with name + live score; own sheet is full-size with 12-column grid (11 numbers + lock). | PLAN §8.2 layout; fits a 390px-wide iPhone in portrait. |
| 2026-11-27 | Color-phase pass button warns "Pass and take a penalty (−5)" when the active player hasn't marked this turn. | Makes the penalty rule visible at the moment it matters. |
| 2026-11-27 | UI test hooks: `data-sheet`, `data-locked`, `data-penalty` on the Qwixx sheet. | Lets the browser acceptance test recompute scores from what is rendered. |
| 2026-11-27 | Chat is stored in the room (last 50) but does not bump `seq`; it's broadcast as separate `chat` messages and resent to a player after every `welcome`. | Chat isn't game state; history lets refreshed or late players catch up. |
| 2026-11-27 | `rematch` = same game, all online players, seat order rotated so the player after the previous first player starts. In the UI, "Play again" sends `rematch` when the same game is selected, otherwise `start`. | Fair first-turn rotation without a separate screen. |
| 2026-11-27 | New players may join whenever no game is in progress (lobby **or** after a game). | Lets a late family member join for the rematch. |
| 2026-11-27 | Host handover is computed, not stored: `effectiveHost` = original host if online, else the first online player. `PublicRoom.hostId` reports the effective host. | Resolves the M2 open issue; the original host regains control on return. |
| 2026-11-27 | New client message `skip` (host only) + optional `GameDefinition.skipAction(state, player)`. Qwixx: roll for an absent active player, otherwise pass (a skipped color phase still incurs the normal penalty). Tic-tac-toe has none. | Resolves the M5 gap: an offline player no longer stalls the white phase. Rules stay in the game package; the room stays game-agnostic. |
| 2026-11-27 | Idle cleanup: every save pushes a DO alarm 24h out; when it fires with nobody connected, the room's storage is deleted (code becomes reusable). | PLAN M7. Alarm logic isn't covered by automated tests (can't fast-forward DO time locally). |
| 2026-11-27 | Your-turn cue: `navigator.vibrate` on the transition to my turn (Android only; iOS Safari has no vibration API) and a flashing tab title while the tab is hidden. | No permissions or sounds needed. Not covered by automated browser tests (headless tabs are never "hidden"). |
| 2026-11-27 | Socket closes immediately on the browser `offline` event; a "Connection lost — reconnecting…" banner shows whenever the socket isn't open. | Found in testing: without it the drop was only noticed by the 60s silence timeout. |
| 2026-11-27 | Error toast moved to the top of the screen. | The chat button now occupies the bottom-right corner. |
| 2026-11-28 | CI/CD: one GitHub Actions workflow, `check` (lint, typecheck, test incl. e2e, build, `wrangler deploy --dry-run`) on every PR/push, then `deploy` on master pushes only. | Same commands as local, so CI can't drift from CLAUDE.md; deploy only ever ships commits that passed. |
| 2026-11-28 | Auto-deploy on every green push to master; no staging. | Family project, low risk; Cloudflare preview URLs don't support Workers with Durable Objects, and the e2e suite runs the real Worker in CI. |
| 2026-11-28 | Cloudflare token is a GitHub `production` environment secret (Workers-edit template, one account); actions pinned to commit SHAs; Dependabot weekly for npm + actions. | Secret only visible to the deploy job; pinned SHAs can't be swapped under us; Dependabot PRs go through the same checks. |
| 2026-11-28 | Deploy tags the Cloudflare version with the commit SHA and smoke-tests `/api/health`; rollback stays manual (`wrangler rollback`). | Makes the live commit visible and rollback targetable without automating a risky step. |

# Milestone summaries

## M0 — Scaffold (`8f2c8c5`)
- pnpm workspace + Turborepo, Biome, strict `tsconfig.base.json`; placeholder packages `@fg/engine`, `@fg/protocol`, `@fg/games`, `@fg/game-tictactoe`, `@fg/game-qwixx`.
- `apps/server`: Hono Worker with `GET /api/health`; `wrangler.jsonc` serves `apps/web/dist` as static assets with SPA fallback.
- `apps/web`: React 19 + Vite + Tailwind 4 hello page that calls `/api/health` through the Vite proxy.
- `pnpm dev` runs wrangler dev (:8787) and Vite (:5173) together. README with setup steps.

## M1 — Engine + tic-tac-toe rules (`b6c611a`)
- `@fg/engine`: `GameDefinition` interface (PLAN §4), `AnyGameDefinition`, `createSeededRandom` (mulberry32), `createTestCtx`, `rollDie`.
- `@fg/game-tictactoe`: pure rules + Zod action schema; 26 tests (legal/occupied/wrong turn/non-player/after game over, all 8 lines, last-cell win, draw, schema).
- `@fg/games`: registry with `getGame` / `isGameId`.

## M2 — Protocol + GameRoom DO (`e3d51ce`)
- `@fg/protocol`: Zod schemas for all client messages, server message types, error codes, room-code helpers.
- Server: room logic as pure functions (`room.ts`, 17 unit tests); `GameRoom` Durable Object (Hibernation API, socket attachments, persistence, per-player views, token reconnect); `POST /api/rooms` (claims a code via DO RPC), `GET /api/rooms/:code/ws`.
- E2E test boots the Worker locally and plays a full game with two WebSocket clients, including a mid-game reconnect.
- Fixed: clients waited 10s on close because the DO didn't answer the close frame.

## M3 — Web client (`4e992b7`)
- Reconnecting socket (backoff + jitter, reconnect on visibility/online, ping/pong keep-alive), Zustand room store, React Router routes Home and Room.
- Room screen: shareable code, players with online dots and host crown, host game picker / Start / Play again, error toasts, name prompt, room-not-found and can't-join states.
- Tic-tac-toe UI (legal cells via client-side `validate`, winning-line highlight). Basic PWA manifest.
- Server: `GET /api/rooms/:code` existence check; runtime ping→pong auto-response.
- Verified with two independent headless browsers: full game, mid-game refresh keeps the seat, Play again, phone-sized viewport.

## M4 — Deploy (`edb60c8`; ready, needs one-time login)
- `pnpm run deploy` builds the web app and runs `wrangler deploy`; one Worker serves static assets, `/api/*` and WebSockets. Workers Logs enabled.
- `pnpm preview` serves the production build locally on :8787; verified static root, SPA deep links, API 404s, room create + WebSocket join. `wrangler deploy --dry-run` passes (≈140 KiB gzipped upload, `ROOM` DO binding, SQLite migration for the Free plan).
- **Not done:** the real deploy and the laptop+phone acceptance check. Wrangler isn't logged in on this machine; run `pnpm --filter @fg/server exec wrangler login`, then `pnpm run deploy`.

## M5 — Qwixx rules (`14f0095`)
- `@fg/game-qwixx`: full rules as a pure `GameDefinition` (roll → simultaneous white phase → active player's color phase → penalty → locks/end check → next player), Zod action schema, scoring helpers. Registered in `@fg/games`.
- 28 tests covering the whole required list: left-to-right and skipped numbers, descending green/blue, lock needs 5 prior marks and counts as an extra mark, two players locking the same row on one white roll, locked dice not rolled and locked rows unmarkable (including in that turn's color phase), penalty only for an active player who marked nothing, never for others, end on 4th penalty / second lock / two locks in one roll, triangle scoring with penalties and shared wins.
- Known gap (for the room layer later): the white phase waits for every seated player, so a player who disconnects mid-roll stalls the game.

## M6 — Qwixx UI (`70106fd`)
- `apps/web/src/games/qwixx/`: dice with pips (locked dice greyed), phase action bar (Roll / white-sum prompt + Pass / colored-dice prompt + Pass with penalty warning / "Waiting for: …"), tappable own sheet with legal cells highlighted, skipped cells dimmed, lock column and penalty boxes, compact collapsible sheets for others with live scores, end-of-game score table with winners.
- Acceptance: a scripted browser test runs three isolated browser contexts (separate storage, like three devices) at iPhone size, joins by link, and plays Qwixx to completion with simple bots (~20–30 rolls). For every player the score recomputed from their rendered sheet matches the final table, and all three see the same table. Ran twice: one game ended on a 4th penalty, one included a locked row.

## M7 — Polish
- **Chat**: floating chat button with unread badge and a bottom-sheet panel; server keeps the last 50 messages and replays them on (re)join.
- **Rematch**: "Play again" restarts the same game with the next player going first; the host can also pick a different game. Late joiners can join between games.
- **Your-turn cue**: vibration + flashing tab title while the tab is in the background.
- **Connection**: top banner while reconnecting; immediate reconnect logic on `offline`/`online` and tab visibility.
- **Room idle cleanup**: 24h Durable Object alarm deletes abandoned rooms.
- **Also fixed the logged gaps**: host controls pass to the next online player while the host is away; the host can **Skip** offline players the game is waiting on (Qwixx).
- Tests: room logic (host handover, rematch rotation, skip, chat history), e2e (live chat, chat history on reconnect, rematch over WebSockets), Qwixx `skipAction`, web `legalCells`. Browser check with three isolated contexts: chat + unread badge, offline notice visible to all with Skip only for the host, Skip advancing the phase, reconnect banner on network loss and recovery.
- Not automatically verified: the 24h alarm and the background-tab title/vibration cue.

## Status after M7
- All milestones implemented except the **live deploy** (M4): run `pnpm --filter @fg/server exec wrangler login` once, then `pnpm run deploy`, and play laptop ↔ phone on the printed URL.
- Ideas for later (not started): Expo iOS app reusing `packages/*`, Playwright multi-player e2e in CI, bundle-size trim (currently ~134 KB gzipped JS).

## CI/CD (2026-11-28)
- `.github/workflows/ci.yml`: `check` job on every PR and push; `deploy` job (needs `check`) on pushes to master, using the `production` GitHub environment. Deploys queue rather than cancel; superseded check runs are cancelled.
- `.github/dependabot.yml`: weekly grouped npm and GitHub Actions updates.
- One-time setup (README → Deploying): Cloudflare API token + account ID + production URL in the GitHub `production` environment.
- Not included: Playwright browser tests in CI (new dependency) and branch protection requiring `check` (needs GitHub Pro on a private repo).

## Spectate, view-as, tap hints (2026-11-29)
Prompted by a real game: a player couldn't cross off a number, and nobody could see her screen.
- **Spectators** live in a separate `RoomState.spectators` list (not a flag on `Player`), so `effectiveHost`, `start`, `rematch` and `skip` can't seat or promote one by accident. A new joiner becomes a spectator when a game is in progress (this replaces the old `GAME_IN_PROGRESS` refusal), when every seat is taken, or on request ("Just watch" on the name screen, or `/room/CODE?watch`). Spectators reconnect by token, can chat, and send `{type:"sit"}` between games to take a seat. Cap: 8.
- **View as player** is client-side: tap a seated player's name to render the game with `me = them` and `readOnly`. This only works because `viewFor` returns the same thing for everyone. Games declare that with `GameDefinition.openInformation`, and the UI offers view-as only then. A game with hidden information would need the server to send a perspective view instead.
- A red banner is always shown while spectating or viewing as someone ("Back to my sheet" / "Take a seat").
- **Tap hints** (Qwixx): only the exact dice sums can be tapped, which wasn't obvious. Tapping any other cell on your own sheet now shows why (`hintFor` in `apps/web/src/games/qwixx/legal.ts`, reusing the rules' `markProblem`). Those cells are `aria-disabled` but still receive taps.

## Dice animation, faded dice, tap-to-confirm, Playwright (2026-11-29)
- **Dice tumble**: when the phase goes roll → white, every client plays a 650 ms tumble, cycling random faces, then settles on the server's numbers. The randomness is UI-only, in `apps/web`, never in game rules. It's skipped when the device asks for reduced motion.
- **Faded dice before a roll**: in the roll phase the previous roll is shrunk, greyed and faded, so nobody plays off last turn's numbers. Before the first roll, blank dice are shown.
- **Undo = tap, then confirm** (chosen over server-side undo or a timed undo). Tapping a highlighted cell selects it: yellow fill and a dashed cross. The action bar then shows "Cross off N in color?" with **Change** and **✓ Cross off N**. Tapping the same cell again, or another cell, changes the choice. This needs no server or rules change. It costs one extra tap per mark, which is worth it for family play.
- **Playwright** (`@playwright/test`, root dev dependency): multi-device browser tests in `apps/web/e2e/*.browser.ts`, run with `pnpm test:browser`, with iPhone-sized Chromium contexts. Locally it starts or reuses `wrangler dev` + `vite`; setting `BASE_URL` runs it against a deployed URL instead, ready for a future staging environment. Not in CI yet.

## Staging (2026-11-29)
- `env.staging` in `wrangler.jsonc` makes a separate Worker, `family-games-staging`, with its own Durable Object namespace, so test rooms never touch real games. Bindings and migrations are repeated there because Wrangler environments don't inherit them.
- CI on pushes to master: `check` → `staging` (deploy, smoke test, Playwright against `STAGING_URL`, traces uploaded on failure) → `deploy` (production). PRs only run `check`.
- The fast tests (unit tests + the server e2e on local workerd, ~2 s) stay in `check`. The slow multi-device browser tests run only against staging.
- Browser test fix: over a real network a button can vanish between `isVisible()` and `isEnabled()`, so the polling loop uses a short timeout instead of Playwright's default wait.

## 3D dice + Qwixx screen polish (2026-11-29)
- **3D dice with CSS transforms, not WebGL.** Each die is a six-face CSS cube (`preserve-3d`). A roll adds whole turns (multiples of 360°) on top of the rotation that shows the server's face, so the dice tumble but always land on the real value. No new dependency (three.js would add hundreds of KB and cost a lot on older phones). Reduced motion snaps to the face.
- Dice show what they mean once they land: the white total under the white dice, and each color's two possible totals during the color phase.
- The action box turns yellow with a "Your move" badge when it's on you. Sheet headers show points per row plus penalties. The active player's summary gets a yellow ring.
- Lock cells show progress toward the 5 marks a lock needs (`2/5`). New crosses draw in.
- Not done: a sticky action bar. The game screen already fits on a phone, so it would only cover the sheet.

## Livelier dice, celebrations, reactions (2026-11-30)
- **Straggler dice**: one or two dice keep rolling (up to ~2.9 s) after the rest settle. Which ones is derived from the rolled numbers, so every device sees the same drama. Highlights, totals and action buttons stay hidden until the last die lands, so nothing gives the roll away. Reduced motion skips all of it.
- **Celebrations** are client-side only, from comparing consecutive snapshots (`qwixx/events.ts`): row locked (confetti in that color), penalty (banner, and your board shakes), game won (confetti). No rules or protocol change.
- **Emoji reactions**: `{type:"react"}` with a fixed emoji list, broadcast as `reaction`. Not stored and `seq` doesn't move. The server drops reactions less than 500 ms apart from the same player. Game-agnostic, so spectators and the lobby get them too.
- **More realistic roll** (same day, supersedes the straggler timing above): 1–4 dice linger, and each die has its own duration (under 4 s including its start delay), turns, direction and bounce height. A `linear()` easing curve slows the spin, tips just past the face and rocks back. All of it comes from a generator seeded by the rolled numbers, so devices still match.

## Dependabot auto-merge (2026-11-30)
- npm **patch and minor** updates merge themselves after `check` and the browser tests pass, then go through staging to production. Majors, `0.x` minor bumps and GitHub Actions updates are merged by hand (the workflow token also isn't allowed to merge workflow-file changes).
- 7-day Dependabot cooldown, so brand-new releases aren't shipped unattended. Security updates skip the cooldown.
- Done in `ci.yml` because built-in auto-merge and required checks need GitHub Pro on a private repo. It uses one new action, `dependabot/fetch-metadata` (GitHub's own, pinned).

## "How to play" walkthrough (2026-12-01)
- 7 short cards for Qwixx, each with a tiny looping demo built from the real board pieces (mini rows, pen-stroke crosses, 3D dice). Scripted frames, no game state. Reduced motion shows each demo's final frame.
- Opens by itself the first time a device sees a game being played (`fg:rules-seen:<gameId>` in localStorage). It comes back from the header's **?** button or the lobby's "How to play" link. Skip closes it at any point.
- The walkthroughs live in the web app's registry (`gameRules`), not in `packages/games`: they are presentation, and the native app will want its own.
- Native `<dialog>` + `showModal()` provides the backdrop, focus trap and Esc, so no modal library is needed.

## Computer players (2026-12-07)
- **Bots are room players with `bot: true`.** They sit in `room.players`, are always "connected", never become host, and have a token nobody is given. `start`/`rematch`/seat rotation needed no change. The host adds, removes and sets their level between games (`addBot`, `removeBot`, `setBotLevel`).
- **One difficulty per room** (`botLevel`, default Medium), not per bot. Simpler to explain at the table.
- **The move choice lives in the game package**, as an optional `GameDefinition.bot(state, player, level, ctx)`. It's pure, gets randomness from `ctx`, and its choice still goes through `validate`/`apply`. A game without the hook can't start with bots (`BOTS_UNSUPPORTED`). Only Qwixx has one.
- **Qwixx levels**: Easy picks a random mark that doesn't skip much and passes often. Medium is greedy about small skips and avoids penalties. Hard scores every option (skipped cells are weighted by how often their number is rolled and by how much of the game is left), plans the roller's white and colored marks together, and locks or takes a 4th penalty to end the game when it's ahead. Seeded simulations check the ordering: roughly 21 / 58 / 65 average points in a 3-way game.
- **Bots move from the Durable Object alarm, not `setTimeout`.** An alarm is stored with the object, so it fires even after hibernation or eviction. The one alarm now does two jobs: a pending bot move (`botDueAt` in storage) or the 24 h idle cleanup. Once a bot move is scheduled, humans acting in the meantime don't push it back. All bots due in a simultaneous phase (Qwixx white dice) move in the same alarm.
- **Pacing**: 0.9–1.8 s of "thinking", plus 4 s when the dice have just changed, so a bot never crosses a number before the dice land on screen. The room layer spots "dice changed" by duck-typing a `dice` field in the game state. That's the only game-shaped thing it looks at, and games without dice just get the normal pause.
- Bots don't move while no human (player or spectator) is online, so an abandoned room doesn't play itself to the end.

## Badam Saat (2026-12-07)
- **House rules, not the classic ones.** The family plays a variant to break the "hold back J/Q/K" habit:
  - **Mirror scoring:** 7 = 7, with each step away from 7 worth one more, so A and K = 13.
  - **Pass anytime:** you may pass even with a playable card.
  - **Calls:** any player can call "you held back ⟨card⟩" at any time. If the call is true, every other player gives the offender a card of their choice. A wrong call costs nothing for now. A penalty can be added later in one place, the `call` branch of `apply`.
- **Hold-backs are tracked on the server** as `(player, card)` pairs recorded at the moment of each pass, and never sent to clients. Each pair can be called once, which stops endless repeat calls.
- **3 players:** one random K or A is removed face-down so the deal is even (17 each). It is revealed at round end. Only an end card is removed, so no suit gets stuck in the middle.
- **7 rounds, lowest total wins**, following the badamsattiplus rules page. The round winner scores 0.
- **No spectators** for this game. It is the first game with hidden hands, so a watcher could relay cards over the phone. This uses a new optional `GameDefinition.allowSpectators` flag, which keeps the room layer game-agnostic.
- **Bots play fair.** They work from `viewFor(state, bot)` only, and infer suspects from the public log of passes and plays. They make calls on their own turn, because the server only moves bots that are in `activePlayers`.
- **Someone down to their last card doesn't give** after a correct call. Otherwise a player with one card left could make a true call, give the card away, and win the round.
- **Game id `badamsaat`** (registry keys are plain identifiers, like `tictactoe`). The package is `@fg/game-badam-saat`. Card ids are strings such as `"S9"`, `"H10"`, `"DA"`.

## Badam Saat UI (2026-12-07)
- **The table is CSS and inline SVG, with no images and no new dependencies.**
  - The felt is radial gradients with a wooden rim drawn by inset shadows.
  - The four suit emblems are hand-written SVG paths.
  - Each suit is a 13-slot track (A to K). It fits a 390px-wide phone with no scrolling.
- **Animations are all derived from consecutive snapshots** (`badam-saat/events.ts`), like the Qwixx celebrations. There is no protocol change.
  - When a 7 opens a suit, its emblem pops and glows and suit pips burst out of it.
  - A played card drops in: from above for other players' cards, from below for yours.
  - A completed suit gets a gold sweep.
  - A call gets a CAUGHT! or WRONG rubber stamp.
  - When someone goes out there's confetti, and the hidden card flips face-up.
  - Everything respects reduced motion.
- **Every card on the table carries a dot in its player's seat colour.** Calls depend on knowing who played what. Tapping someone else's card is how you call them, and the card keeps a ✓ or ✗ afterwards. There is no separate "call" screen.
- **Tap-then-confirm** for playing, giving and calling, as in Qwixx. A selection that stops being valid (someone else moved) is dropped. Tapping an unplayable card shows a hint toast.
- **"Pass anyway" is styled as a risk** when you hold a playable card, so the house rule is visible at the moment it matters.
- **Reuse:** `Confetti` moved to `components/confetti.tsx` and `useFrames` to `hooks/use-frames.ts`. Qwixx and Badam Saat now share them.
- **Mid-game joiners are refused, with a clear message.** The room screen also says "can't be watched" if an unseated viewer ever gets no view.

## Badam Saat computer players (2026-12-07)
- **Bots only see their own view.** `badamBot` begins with `viewFor(state, bot)`, and a test checks that changing other hands or the secret hold-backs never changes its move.
- **Calls need proof from the public log.** The bot replays the round's log. A pair `(player, card)` counts as proven when the player passed while the card was playable and later played it, with no unseen gift reaching them in between. Cards only enter a hand through gifts, so they must have held the card when they passed. In 300 simulated matches every bot call was correct.
- **How each level calls:** Easy calls 25% of proven hold-backs, Medium 70%, Hard all of them. The decision is a stable hash per suspect, not a dice roll on every turn, so an Easy bot doesn't eventually call everything just by being asked often.
- **How each level plays:**
  - **Easy** plays a random legal card, never holds back, and gives a random card.
  - **Medium** dumps points while favouring cards that lead to its own cards. It holds back rarely: at most 1 card, only with 9 or more in hand, and only when every option would open 6 or more cards for others.
  - **Hard** also weighs how many cards a play opens for the other players. It holds back more (up to 2 cards, with 6 or more in hand). When giving, it avoids cards the receiver could play straight away.
- **Measured strength:** average match totals in 300 seeded three-way matches were Easy 218, Medium 143, Hard 93 (lower wins). The test suite checks the ordering.
- **Bots call only on their own turn.** The server moves only bots that are in `activePlayers`. Letting them call off-turn would need a room-layer change, which isn't worth it.
- **The lobby's "Add computer" button turns off when the chosen game's table is full.** That keeps Badam Saat to 3–4 seats (1–3 bots beside at least one human). The server still enforces player counts at `start`.

## Review fixes (2026-12-07)
- **A call must name a card the target has already put on the table.** Free calls on any card would let a modified client probe which cards someone is still holding, because the answer reveals a hold-back. This matches the family's own example (call after they finally play it) and what the UI already offered.
- **Skipping an absent player plays their costliest playable card and passes only when nothing fits.** Always passing recorded hold-backs against someone who wasn't there and could stall a round on their cards. Bots use the same fallback.
- **A bot's hold-back allowance counts every card a pass would record**, since one pass records all playable cards at once.
- **"Add computer" checks whether the table is full against the game the computer would join**, not tic-tac-toe, which is selected by default and has only 2 seats.


## Badam Saat double-tap (M12, 2026-12-07)
- **Double-tap plays straight away; a single tap still selects and confirms.** Older players asked for fewer steps, but a stray single tap shouldn't play a card they meant to hold back.
- **Double-tap is detected by hand** (`useDoubleTap`: same card twice within 400 ms) rather than with `dblclick`, which iOS Safari doesn't reliably fire on buttons. Cards use `touch-action: manipulation` so the second tap doesn't zoom the page.
- **Only your own playable cards light up as tappable slots on the table.** Slots for cards you don't hold still shimmer but do nothing. Calls keep their confirm step, since a call isn't undoable and affects everyone.

## Badam Saat big-card table (M13, 2026-12-07)
- **Each suit is three piles: low stack, the 7, high stack**, with the next slot on each side. Only the end card of a stack shows, with up to three card edges beneath it, so table cards grow from ~25 px to up to 4 rem wide.
- **Tapping a stack opens the whole suit as a small 13-card row.** That's the only place buried cards can be tapped to call, which keeps calls possible without cluttering the big view.
- **Names are off the table.** Opponents are colour discs (initial, card count, turn ring). The room's name chips hide while a game in the web registry's `ownSeats` set is being played. The action bar still says whose turn it is by name, since that's the one thing players ask.
- **The action bar keeps a fixed minimum height, and a double tap counts wherever the second tap lands.** Testing showed the first tap swaps the bar's message, which made it shorter. The hand jumped up, and the second tap hit the card below.

## Badam Saat open-ended scoring (M14, 2026-12-07)
- **Cards cost their distance from 7** (7 = 0 … A/K = 6), replacing the mirror values (7 … 13). The ordering between cards is the same, so the bots' weights and skip choices didn't need retuning. The bot tournament still ranks Hard < Medium < Easy.
- **No fixed number of rounds.** A new `finish` action, valid only between rounds from any seated player, ends the game. Bots never send it, so a table never ends without a human choosing to. The state shape is unchanged, so games in progress during the deploy carry on.
- **End game asks for a second tap** ("End for everyone"), because it ends the game for the whole table.
- **The score card is a pop-up**, opened from a 📋 Scores button at any time. It opens by itself once per finished round and at game end, but not on a reload or at a rematch's start.
- Bot simulations in tests send `finish` after 7 rounds, to keep a fixed-length match for comparing levels.

## Badam Saat one-screen phone layout (M15, 2026-12-07)
- **The target is a 390×664 screen** (an iPhone 13 with Safari's bars showing). Everything fits there: table 312 px, action line 64, hand fan 112, dock 68. On the 568 px iPhone SE the dock covers the bottom of the fan. The ranks at the top still show, and the page scrolls.
- **Table cards size themselves from the screen height** (`min(19.6vw, 25dvh − 6.9rem, 5.6rem)`), so taller phones get bigger cards.
- **The hand is one fan, not one row per suit.** Suits go ♠ ♥ ♣ ♦ so colours alternate. Cards step along by whatever the screen width allows, turn through at most 20° and dip at the ends. Each card's rank sits in its exposed top-left corner (`text-left`, since buttons centre text by default).
- **Highlighting is by lifting.** Playable cards rise 18 px and glow, and other cards dim only slightly (`brightness 0.88`) so they stay readable. When it isn't your turn the whole hand fades, as a "not now" signal.
- **Players and scores live in a fixed bottom dock.** It's padded so the floating reactions and chat buttons sit over its corners. The player the game is waiting on is lifted, tinted and ringed.
- **The action bar is one fixed-height line during play** (`h-16`), so nothing moves between the two taps of a double tap. Between rounds it goes back to a roomier box.
- **Browser tests tap a card's rank glyph**, which is what a finger can reach in the fan. The glyph's span hugs the text (`self-start`) so its centre really is on the visible corner.
| 2026-12-07 | 5-3-2 (M16): game id `fivethreetwo`, package `@fg/game-five-three-two`, exactly 3 players, own card helpers (Aces high, 30-card pack) rather than importing Badam Saat's. | Games stay independent; the card id format ("SA", "H10") is the same, so the web can reuse Badam Saat's card faces. |
| 2026-12-07 | 5-3-2 scores tricks − target per round (0 for making it exactly), open-ended like Badam Saat, highest total wins. | Pagat only counts tricks, which rewards whoever drew the 5 role more often. Relative-to-target is fair and matches the pulling idea. |
| 2026-12-07 | 5-3-2 pulls happen after trumps are named and the rest of the cards dealt. The victim's hand is shuffled into a secret `faceDown` order when each pull starts; the taker sends `take{index}`. | A real blind pick that's still deterministic inside `apply()`; nobody (not even the victim) learns the order. |
| 2026-12-07 | 5-3-2 give-back rule: any card but the one just taken, from a suit the taker holds ≥ 3 of counting the taken card. | Pagat says "keep at least two" but not when to count; counting after the take is simplest, and with 11 cards some suit always has 3, so a legal give-back always exists. |
| 2026-12-08 | 5-3-2 give-back: any card in hand may be given back — no keep-2-of-a-suit minimum, and the card just taken may go straight back. `givable()` removed. | Family's house rule. Supersedes the 2026-12-07 entry. |
| 2026-12-08 | 5-3-2: when a round ends, the last trick stays on the felt ("X won the last trick", **Scores ▶**) until the player taps; only then do the round summary and score card appear. Client-only hold, and only for a play → roundOver change seen live. A reload goes straight to the scores. | Players wanted to see how the final hand went before the scores replaced it. No server state or timers needed. |
| 2026-12-08 | 5-3-2 give-back: any card, the taken one included, but never a suit's last card (`givable()`: suit count ≥ 2 counting the taken card). | Family's rule: emptying a suit by a give-back isn't allowed; keeping just 1 is fine. 11 cards in 4 suits always leave a legal choice. Supersedes the earlier "any card" entry. |
| 2026-12-08 | Optional `GameDefinition.botPauseMs(prev, next)`: a pure pacing hint the room adds to a bot's think time. 5-3-2 returns 3.2 s after a trick is won mid-round. On the web, a won trick shows a big "X won the trick" banner and is swept off the felt after 4.5 s. | Bots led within ~1 s, wiping the trick before anyone saw who won; when you won, the old trick lingered and hid that it was your lead. A hint keeps pacing out of the room layer's game-specific code (unlike `freshRoll`). |
| 2026-12-08 | Undo = the move waits 3.5 s on the phone (Undo bar; ✕ sends now), only then goes to the server. Card plays/give-backs, Qwixx marks and passes, tic-tac-toe marks are undoable; rolls, trumps, dealing go at once. Input is locked while a move waits. | Server-side rollback would show opponents a card that then vanishes, needs per-game support, and fights the bots' timers. Cost: others see your move up to 3.5 s later. |
| 2026-12-08 | Home remembers the last room (`fg:last-room`) and shows "Back to room XXXX"; a Reset link forgets the name, last room and seat tokens. | "← Games" used to strand you: the name stayed but the way back into your game didn't. Seat tokens already let you reclaim the seat. |
| 2026-12-08 | Game pictures (`games/art.tsx`) are drawn from the real card faces and dice, no image files. Home shows them as a tossed collage; the lobby picker uses them as panels. | Matches the games exactly, no assets to load, and works offline. |
| 2026-12-07 | 5-3-2 trump phase: everyone's view shows only their first 5 cards. | Mirrors the 5-then-3-then-2 deal; the trump-maker decides on 5 cards like at a real table. |
| 2026-12-07 | 5-3-2 bots (M17) decide from `viewFor(state, bot)` only. Easy plays random legal cards; Medium wins cheaply or throws low; Hard counts the cards still out (leads sure winners, draws trumps, keeps high cards it would only lose). The face-down pull pick is random for every level. | Same "no peeking" rule as Badam Saat bots. Hard vs Medium is a modest edge (≈ +1.5 per 6 rounds) — trick-taking with 10 cards leaves little room. |
| 2026-12-07 | Card UI shared by Badam Saat and 5-3-2 moved to `apps/web/src/games/shared/` (`cards.tsx`, `hand.tsx`, `action-bar.tsx`). `cards.tsx` parses card ids itself instead of importing Badam Saat's helpers; `Hand` takes `aceHigh` and a suit order. | A second card game needed the same faces, fan and action bar; the card id format is common, the rank order isn't. |
| 2026-12-07 | 5-3-2 table (M18): opponents sit left and right with the trick laid toward each player; the finished trick stays on the felt with "X won it" until the next lead (from the public log, no timers). Next player sits on your right (play goes to the right, as in pagat). | Older players see who won without a disappearing animation; no extra state. |
| 2026-12-07 | 5-3-2: trump choice, face-down pull cards and the "now give one back" step all happen on the felt; the round summary replaces the felt between rounds. The dock shows "tricks won / target" per player. | One place to look for "what do I do now"; between rounds the trick is irrelevant and the summary needs the room. |
| 2026-12-07 | 5-3-2 banners only for "X took your card" and the winner; no per-trick or per-round banners. | The score card already pops up after each round, and a banner over the trump buttons confused the flow. |
| 2026-12-07 | Mendicot (M20) follows pagat's **Dehla Pakad** page (the link given): centre pile taken on two wins in a row, tens decide the hand. Trumps by pagat's method 2: the player after the dealer names them from their first 5 cards. Id `mendicot`, exactly 4 players, partners opposite (seats 1 & 3 v 2 & 4). | Method 1 ("first player who can't follow sets trumps") would work online, since the server enforces following suit, but method 2 matches 5-3-2's flow and screens, which suits older players. Method 1 could be added later as a room option. |
| 2026-12-07 | Mendicot gaps in pagat filled: a hand always has a winner (dealers need 3 tens, non-dealers 2, so 2–2 goes to the non-dealers); after a Kot the run count restarts; game is open-ended, ranked by Kots then hands won, a full tie has no winner (`winners: []`). | Pagat only lists some outcomes; these follow directly from "non-dealing team takes 2 tens → wins". |
| 2026-12-07 | The pile is public in the view (tricks are played face up), and the "last trick" is detected by everyone's hand being empty. | Everyone saw the cards go down; the UI shows which tens sit in the pile. Hand-emptiness works for test positions with short hands too. |
| 2026-12-07 | Mendicot bots (M21): Medium and Hard play with their partner — no overtaking a winning partner, a ten slipped to a partner whose card will hold (ace, trump, or for Hard an unbeatable card), tens kept back otherwise. Strength is measured as share of tens caught (Medium ≈ 67% v Easy, Hard ≈ 56% v Medium). | Tens, not tricks, decide Mendicot; share of tens is a smoother measure than hands won. |
| 2026-12-08 | Trick-taking felt pieces (BigCard, TrumpBadge, TrumpPicker, FeltNote, FELT_H) moved from 5-3-2 into `games/shared/felt.tsx`; Mendicot reuses them. | Second trick-taking game: shared once there were two users, not before. |
| 2026-12-08 | Mendicot dock shows teams, not players: two panels with discs, "n/need tens" and Kots; 📋 Scores moves to the felt header and the hand summary. | The dock must clear the room's reactions and chat buttons (as 5-3-2's does); two team panels plus Scores didn't fit in what's left on a 390px phone. Teams, not players, are what matters in Mendicot. |
| 2026-12-08 | Kots are common with these rules (≈45–65% of bots-only hands): the pile only moves on a second win in a row and the last trick sweeps the rest, so tens travel in lumps. Kept as the rule says. | Faithful to pagat; revisit (e.g. collecting every trick as a room option) if the family finds Kots too cheap. |
| 2026-12-08 | Tapping a game on the home page opens a sheet: "Play now with computers" (new room, computers up to min(max, 4) seats, auto-start) or "Create a room & invite family" (lobby with that game pre-selected; computers can still be added while waiting). | One tap to a game for solo play. The choice rides in router location state, not the URL, so reloads and shared links land in a plain lobby; solo is client-orchestrated (addBot × n, then start), so no protocol change. |
| 2026-12-08 | No Undo bar for a forced move: games pass `sendAction(action, { forced })` when only one card could be played (or given back in 5-3-2). Badam Saat counts too, although passing is always allowed there. | The room layer stays game-agnostic; only the game knows what was legal. Asked for by the family: undoing your only card is pointless. |
| 2026-12-08 | ⚙ Settings per phone: Undo time (Off/Short/Normal/Long) and "Fast computers". Fast pace is a per-person flag on the server; bots hurry (¼ of the usual wait) only when *every* person seated has it on. Space bar = send my waiting move now + `hurry`, honoured only when you're the one person at a table of computers. Triple tap = double tap, then one more quick tap sends without Undo. | Speeds up solo play without ever rushing another person at the table. Bot pacing is shared server state, so "skip the delay just for me" can only mean "when I'm the only one there". |
| 2026-12-08 | Game options: an optional `optionsSchema` on `GameDefinition`; the room parses `start.options` with it and keeps the result for rematches. Games without a schema still never see options. | Saripat is the first game with house rules (the Kokankanya page itself calls one rule optional). Parsing with the game's own Zod schema keeps rule 5 (validate every inbound message) without the room knowing any game. |
| 2026-12-08 | Saripat follows the Kokankanya page: two dice, enter only on a double six (both dice), Ludo-style captures, ✕ squares safe, 2 or 4 players (3 allowed too), first to get all 4 home wins. Where the page is silent: each die moves a token separately, exact count to home, no extra rolls, captured tokens re-enter like new ones. Options: Quick start (any 6 enters), Must capture (page's optional rule; off by default), Partners (4 players). | The page is the family's reference. A double-six-only start is slow (1 roll in 36), so Quick start is one tap away in the lobby. |
| 2026-12-08 | Board geometry lives in the rules package (`loopCell`, `cellAt`, `SAFE_SQUARES`): a 19×19 grid, 68-square loop, safe squares at each arm's tip and 4th from each end. The UI only draws it. | One source of truth for "which square is safe / where does this token go"; tests check the loop is continuous. |
| 2026-12-08 | The web app lists only games that have a UI component (`shownGames`). | Lets a game's rules milestone merge before its screen exists without breaking the lobby. |
| 2026-12-08 | Saripat bots (M25): Hard scores each move by progress, captures (worth the victim's lost progress), reaching the home column, and the chance an opponent's next roll hits the landing square (two dice: one die or the sum). Head to head over 400 two-player games: Hard beats Medium 92.5%, Medium beats Easy 66%, Hard beats Easy 95.5%. | A race game rewards caution and timing more than card games do, so a one-move risk model already plays far better than the simple rules. If Hard feels unbeatable to the family, Medium is the step down. |
| 2026-12-08 | Saripat board UI (M26): a cloth cross drawn with CSS grid from the rules package's geometry; tokens are buttons positioned in grid units so they slide between squares. Tap a pulsing token to move it; with two usable dice, tap a die to choose (a dashed ring shows where it lands). Waiting tokens sit in the corner beside their entry; finished ones in their colour's triangle of the centre. | Phones first: one tap per move, the choice of die only when it matters. |
| 2026-12-08 | The app starts Saripat with Quick start on (the rules package default stays the page's double six). The host can switch it off in the lobby's House rules, and the choice is remembered. | A double six comes once in 36 rolls; on a phone the first few minutes would be nobody moving. |
| 2026-12-08 | Saripat "How to play" (M27): five cards with demos on a strip of cloth squares (coming in, two dice, capture, home) plus a text card for the house rules. Browser tests: two phones set house rules, play until both have a token out and see the same board; "Play now" seats three computers. | Same pattern as the card games' walkthroughs; the demos reuse the board's colours and the real dice. |
| 2026-12-08 | 5-3-2 Hard looks ahead (M28): for each decision it guesses the hidden hands up to 80 times (matching hand sizes, suits players have shown out of, and cards it saw in pulls), plays each legal card out to the end of the hand with Medium's rules, and plays the card that wins most tricks on average. Work is capped at 300 hands played out per decision (≈4 ms for an opening lead). Over 240 matches against two Mediums: Hard +3.2 a match, Mediums −1.6 (the old card-counting Hard: +0.8 / −0.4). Trumps and give-backs stay as before. | The family found Hard easy to beat. Look-ahead plays like someone who counts cards and plans the rest of the hand. The cap keeps a bot move well inside a Worker's 10 ms CPU limit on the free plan. |
| 2026-12-08 | Quick play (M29) only ever acts where there's no real choice: rolling, passing when nothing fits, the only legal card or token move. It never crosses off in Qwixx, never holds back or passes with a playable card in Badam Saat, never picks trumps or takes a card in 5-3-2. The Undo bar still applies to one-tap plays (set Undo time to Off for none). | Speeds up players who know the games without the app making decisions for them; the server still validates everything. |
| 2026-12-08 | Keyboard: one shared vocabulary for every game (← → pick, Enter play, R roll, P pass) rather than per-game letter keys; the highlight reuses each game's tap selection where it has one. Key names are lower case in code (`enter`, `arrowright`) because Biome reads capitalised object keys as React components. | One thing to learn; no new highlight visuals for Qwixx or the card hands. |
| 2026-12-08 | 5-3-2 trick shown as a pile in playing order rather than cards laid toward each seat; the hand stops putting trumps first (always ♠ ♥ ♣ ♦) and marks trumps instead. | Family feedback: which suit was led wasn't obvious, and alternating colours is easier to read than a moving trump group. |
| 2026-12-08 | Home tiles animate on mouse hover or keyboard focus only, not on touch or click focus. | Restarting the picture between press and release swallowed the click (the pressed element was remounted). |
| 2026-12-08 | Browser tests retry up to 3 times, locally and in CI (was 1 in CI, 0 locally). | Against staging, a few multi-phone tests hit the 1-minute timeout under full parallelism and then passed on a plain rerun; retries keep a slow deal or round trip from blocking a deploy, and Playwright still reports them as flaky. |
| 2026-12-08 | Dependabot PRs that fix a high or critical advisory auto-merge even as major bumps (and for GitHub Actions), once checks and browser tests pass; staging browser tests still gate production. Detected by asking GitHub's public advisory database which high/critical advisories affect the old version but not the new one. | Security fixes shouldn't wait on a person; the advisory API needs no extra secret (Dependabot's own alert lookup needs a personal token). A failed lookup counts as "not a security fix", so nothing merges by accident. |
| 2026-12-08 | 5-3-2: trumps can't be led until someone has cut this round (played a trump on a trick led in another suit), except by the player who chose trumps or a player holding only trumps. Following suit with trumps and cutting are unchanged; trumps led and followed don't count as a cut. `playableCards` in the rules package is the one check for the server, bots and the glowing cards. | The family's rule. Lives in the pure rules so the server enforces it and the UI can't drift. |
| 2026-12-08 | 5-3-2 trick layout: each card sits toward its player (left player up-left, right player up-right, yours below in the middle), still overlapping in play order. Trump choice asks for confirmation ("Make ♥ trumps?" / Change / Yes), always, Quick play included; the hand previews the ★ trump marks meanwhile. | The pile alone made it hard to tell who played what. Trumps decide the whole round and can't be undone, so one extra tap is worth it. |
| 2026-12-08 | Connect 5 board layout is our own: the top five rows hold the 48 non-Jack cards in reading order, suit by suit, and the bottom five rows are the top turned half a circle, so every card's twin is the space opposite. Computed in the rules package, not typed in as a table. | An original game rather than a copy of a boxed one, and easy to explain ("its twin is opposite"). Two copies far apart keep both choices meaningful. |
| 2026-12-08 | Connect 5 plays with 2, 3, 4 or 6: 2 and 3 are solo, 4 is 2 teams of 2, 6 is 3 teams of 2 (`team = seat % teams`, so turns alternate teams). Two sides need 2 lines, three sides need 1. New optional `GameDefinition.playerCounts` lets the room refuse 5 with `WRONG_PLAYER_COUNT`. | The family's choice; min/max alone can't express "not 5". The room still never names a game. |
| 2026-12-08 | Connect 5 lines: after each chip, the run of the team's chips and corners through it in each direction is scanned and 5-cell windows containing the chip are accepted from one end, each sharing at most one cell with the team's lines so far. Chips in lines are locked against one-eyed Jacks. Dead cards: one swap a turn, before playing; Jacks are never dead. `pass` only when no play is legal and the swap is used (or there's no dead card). | Matches the rules given (two lines may share one chip; a run of 9 is two lines). The pass keeps a rare all-dead hand from locking the game. |
| 2026-12-08 | Connect 5 bots (M31): Medium and Hard share one window score (each 5-cell window through a space, weighted 1/3/9/30/500 to build and 0/1/4/20/300 to block). Hard adds what only it knows: the spaces its other cards cover (each worth 0.4 of the next step up), fours it can finish next turn, and odds from counting the face-up discards. Head to head over 1,000 fresh 2-player games: Hard beats Medium 52.7% (54% in 2v2 teams), Medium beats Easy 98%, Hard beats Easy 98.5%. Steeper weights, a one-turn look-ahead with its own hand and an "option value" for cards with two open spaces all tested at or below 50%. | Connect 5 is mostly decided by the cards dealt, so between two sensible players skill moves the needle only a little; Hard's edge comes from information Medium ignores, not from bigger numbers. Worst Hard decision ≈2 ms, well inside a Worker's CPU limit. |
| 2026-12-08 | Connect 5 view shows the whole discard pile (`discard`) since the last reshuffle, not just a count. | Every card was played face up for all to see; a careful player remembers them, and Hard's card counting needs them. |
| 2026-12-08 | Connect 5 board UI (M32): the board is a 10×10 grid of little white cards sized `min(100%, 100dvh − 22.5rem)` so board, action bar, hand and dock fit an iPhone 13 without scrolling; text inside uses container units (`cqw`) so it scales with the board. Tap a card and its spaces glow; tap one to play. With nothing picked, a tap on a space plays the one plain card that fits it (never a Jack, too precious to spend by accident), and small dots mark the spaces your cards fit. Jacks wear 👀 (wild) / 👁 (removes) badges and dead cards ✕ in the hand; the action bar offers Swap / Pass only when they're the move. | Two taps per move at most for older players; the board stays the biggest thing on screen. |
| 2026-12-08 | The lobby, home sheet and "Play now" seat count use `playerCounts` (`player-counts.ts`): "2–4 or 6p", the Start button stays off at 5. The shared fanned hand keys duplicate cards apart (two decks) and takes an optional badge per card. | One place that knows which table sizes work, matching the server's check. |
| 2026-12-08 | Connect 5 Jacks in the browser test (M33) are used whenever the player happens to be dealt one, rather than by rigging the deal. | The room has no test hook to set hands, and adding one only for tests would put test code on the server. Over a full game against computers, a Jack almost always comes up (wild in 3 of 4 runs, one-eyed in 2 of 4); the rules unit tests cover both Jacks exactly. |
| 2026-12-08 | Connect 5 now uses the family's printed board layout and its look: typed in as a 10-row table (replacing the computed half-turn layout above), white paper with black grid lines, rank top-left and suit bottom-right in a plain font, poker-chip rings on the free corners, the two Jack reminders printed above and below, poker chips in team colours. The photo showed 3♦ three times and 3♠ once; the 3 between 2♠ and 4♠ in the second row is taken as 3♠. | The family plays on that board at home, so online should look and feel the same. Every card must appear exactly twice (tested). |
| 2026-12-08 | Badam Saat: you must play if you can. `validate` refuses a pass while any card in hand fits; the Pass button only shows when nothing fits. Calls, the `give` phase, gifts, hold-back records and the bots' hold-back/call play are removed (not kept behind a house rule). Replaces the "Pass anytime" and "Calls" house rules of 2026-12-07. | The family's choice. With no legal hold-backs there's nothing to call, so the whole mechanic goes. A room that was mid-"give" when this deploys can't finish that game (its phase no longer exists); start a new one. |
| 2026-12-08 | After a game ends, a bar at the top of the room gives the host **Play again** and **Other games ↓**; others see "Waiting for … to start the next game". Tapping a game in the list then asks "Start ⟨game⟩?" (with its house rules) before starting. The lobby picker is unchanged. | The next-game picker sat below the board and final scores, so players thought there was no way to start over. |
