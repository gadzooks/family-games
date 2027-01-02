# ARCHITECTURE.md — how the codebase fits together

A one-page map. The full spec and milestones are in `PLAN.md`, and the reasons behind each choice are in `DECISIONS.md`. **Keep this file current** when packages, data flow or cross-cutting mechanisms change.

## Packages

```
packages/
  engine/        @fg/engine     GameDefinition interface, GameCtx, BotLevel, seeded RNG, dice helpers, shuffle
  cards/         @fg/cards      playing cards: Suit, Card ("SA", "H10"), suitOf, rankLabel, deck(), cardSchema(),
                                rankValue(), sortCards() — each game passes in its own ranks and orders
  room/          @fg/room       the pure room logic (room.ts) and computer pacing (pacing.ts), run by the
                                server's Durable Object and by the phone's local room (solo play offline)
  protocol/      @fg/protocol   client→server Zod schemas, server→client TS types, error codes, room codes,
                                profile / leaderboard HTTP schemas (accounts.ts)
  games/         @fg/games      registry.ts: { tictactoe, qwixx, badamsaat, fivethreetwo, mendicot, saripat, connectfive } keyed by gameId
    tictactoe/   @fg/game-tictactoe
    qwixx/       @fg/game-qwixx      rules + bot.ts
    badam-saat/  @fg/game-badam-saat rules (hidden hands, allowSpectators: false) + bot.ts
    mendicot/    @fg/game-mendicot   Mendicot / Dehla Pakad: 2 teams, centre pile, tens (hidden hands) + bot.ts
    five-three-two/ @fg/game-five-three-two  5-3-2 trick-taking rules (hidden hands, face-down pulls) + bot.ts
    saripat/     @fg/game-saripat    cross-board race game with house rules (optionsSchema) + bot.ts
    connect-five/ @fg/game-connect-five  Connect 5: cards → chips on a 10×10 board, teams, lines of five (hidden hands) + bot.ts
apps/
  server/        @fg/server     Cloudflare Worker (Hono) + GameRoom Durable Object
  web/           @fg/web        React + Vite + Tailwind + Zustand SPA, served by the same Worker
```

Dependency direction (an arrow means "imports"):

```
web ──► games/registry ──► games/* ──► engine
 │  ╲                                    ▲
 │   ╲─► room ──► games/registry, protocol
 └──► protocol ◄── server ──► room
```

- **`packages/*` are pure TypeScript.** No Cloudflare, DOM, React or Node imports. A future Expo app reuses them unchanged.
- **Game packages get no `Math.random` or `Date.now`.** Randomness and time come from `ctx`.
- **The server reaches games only through the registry** (`getGame(id)`), so the room layer never names a game.
- **The web app imports game packages directly**, but only for pure helpers: `validate` to grey out UI, scoring for display.

## Request and message flow

```
Browser ──HTTP POST /api/rooms──────────► Worker (Hono, app.ts) ──claim()──► GameRoom DO
Browser ──WS /api/rooms/:code/ws────────► Worker ──forward upgrade────────► GameRoom DO (one per room code)
Browser ──HTTP /api/profiles, /api/me, /api/leaderboard, /api/results──► Worker ──► D1 (accounts.ts)
GameRoom DO ──hello{session}: who is this? / game over: save result──► D1

client intent {type:"action", action}
   │ protocol Zod schema (clientMessageSchema)          ── reject → {type:"error"}
   ▼
room.ts  act(): game.actionSchema.safeParse → validate(state, action, by) → apply(state, action, by, ctx)
   │ seq + 1, persist RoomState to DO storage
   ▼
for each socket: stateFor(room, playerId) = { seq, room, view: game.viewFor(state, playerId), activePlayers, result }
```

- **Full-state sync.** Every change sends each socket its full per-player view, plus a monotonically increasing `seq`. There are no diffs, and reconnecting is simply `hello{token}` followed by a fresh snapshot.
- **Server is authoritative.** Clients send intents only. Dice, shuffles and legality are decided on the server.
- **Hidden information lives in `viewFor`.** It should return only what that player may see, and must cope with a player id that isn't seated (a spectator).

## Server: pure room logic vs. Durable Object glue

- **`packages/room/src/room.ts`** (`@fg/room`) holds all room behaviour as pure functions over `RoomState`: `join`, `sit`, `start`, `rematch`, `act`, `skip`, `addBot`, `removeBot`, `setBotLevel`, `restartRound`, `setPace`, `botStep`, `chat`, `stateFor`. Each returns a new state, or `{ error }`, and they are unit-tested in plain Node. `handle(room, by, msg, deps)` routes every message except `hello`, `hurry`, `react` and `chat` (which need the DO's sockets, alarm or broadcast) to them; the same room object back means nothing changed.
  - **A bug in one game can't break a room.** Calls into a game (`setup`, `validate`, `apply`, `restartRound`, `skipAction`) run inside `guarded()`, so a throw becomes an `INTERNAL` error and the room is unchanged; a computer whose `bot()` throws falls back to `skipAction`. The DO's `commit()` runs everything that calls game code (snapshots, which computers are due and their pause, the leaderboard record) *before* saving, so a state nobody can be shown is never stored and a failed commit always means nothing changed. A join's `welcome` is sent only after it is saved.
- **`apps/server/src/game-room.ts`** is the Durable Object, a thin wrapper:
  - **WebSocket Hibernation API.** It accepts sockets with `ctx.acceptWebSocket`. The player id rides in the socket attachment, so the DO can be evicted between messages without dropping connections.
  - **Keep-alive.** Raw `"ping"` gets `"pong"` via `setWebSocketAutoResponse`, without waking the DO.
  - **Persistence.** The whole `RoomState` is `storage.put` after every change and loaded in `blockConcurrencyWhile` through `loadRoom()`, which upgrades a room saved by an earlier deploy: `RoomState.v` (`ROOM_VERSION`) for the room's own shape, and `GameDefinition.stateVersion` for a game's state — a saved game under another version goes back to the lobby rather than meeting rules it doesn't fit.
  - **One alarm, two jobs.** It is either a pending **bot move** (`botDueAt`, after a 0.9–1.8 s "think" delay; `botWaitMs` in `@fg/room`'s `pacing.ts`, shared with the local room) or the **24 h idle cleanup** that deletes the room.
  - **Bot pacing.** On top of the think delay, a game may ask bots to wait so people can see what just happened: `GameDefinition.botPauseMs(prev, next)` (5-3-2: 3.2 s after a trick is won; Qwixx and Saripat: `DICE_SETTLE_MS` after a fresh roll, via `freshRoll` from `@fg/engine`). The server never looks inside a game's state for this.
  - **Fast pace and hurry.** When every person seated has "fast computers" on (`setPace`, `fastPace`), the whole wait is scaled to a quarter. `hurry` (Space bar) re-sets the alarm to now, but only for someone alone with computers (`canHurry`), so nobody else at a table is rushed.
  - **Solo controls.** The same `canHurry` check lets someone alone with computers change `setBotLevel` mid-game and send `restartRound`. Games played in rounds (Badam Saat, 5-3-2, Mendicot) implement the optional `GameDefinition.restartRound(state, ctx)`: a fresh deal of the round in progress, same round and dealer, earlier scores kept, or null between rounds. Other games start over through `setup()` with the same seats and house rules. On the web this is the bottom-centre 🤖 button (`components/solo-menu.tsx`).
- **`apps/server/src/app.ts`** holds the Hono routes: `/api/health`, `POST /api/rooms`, `GET /api/rooms/:code` (exists check), and `/api/rooms/:code/ws`; and for profiles: `GET/POST /api/profiles`, `POST /api/profiles/:id/sign-in`, `POST /api/profiles/:id/reset-pin` (admin), `GET/PATCH /api/me`, `DELETE /api/me/session`, `GET /api/leaderboard`. A signed-in device sends `Authorization: Bearer <session>`.
- **`apps/server/src/accounts.ts`** is all the D1 queries over the tables `profiles`, `sessions` and `results`. The schema lives in `apps/server/migrations/*.sql` (wrangler's built-in D1 migrations, recorded in the database's `d1_migrations` table): `pnpm dev` applies them locally, the e2e harness with `harness.getWorker().applyD1Migrations("DB")`, and CI with `wrangler d1 migrations apply DB --remote` right after each deploy. PINs stored as SHA-256 hashes, and the leaderboard query (hidden profiles left out except for the viewer).
- **Profiles in rooms.** On `hello` with a `session`, the DO looks up the profile in D1 and calls `join(…, profileId)`; the player is seated under the profile's name and `profileId` rides on the `Player` (never broadcast). After every commit, `finishedGame(prev, next)` (pure, in `room.ts`) returns a `GameRecord` only on `playing → over` with at least one signed-in human; the DO then saves it with `recordGame`, after the new state has gone out. D1 lives in one region, so these calls add a round trip for faraway players, but only when joining and after a game ends — never on a move.
- **Guest games join a profile made later.** `finishedGame()` also lists the guests seated, with their seat tokens. The DO's `recordGame` saves them in `guest_results` under `SHA-256("seat:" + token)`, in a batch of their own after the signed-in rows (so a deploy that runs before its migration loses no signed-in result), and deletes guest rows older than 31 days (phones forget seat tokens after 30). `POST /api/profiles` takes the phone's seat tokens (`guestTokens`, from `savedSeatTokens()`; a list that doesn't fit is ignored, never refused), and `claimGuestGames` moves the matching rows into `results` for the new profile in one batch, so they're claimed once. Sign-up asks first ("Add the games I played on this phone as a guest", ticked), since a shared phone's guest games may be someone else's. On the phone, `createProfile` also hands its queued offline guest games (`profileId: null`, at most 20) to the new profile and uploads them. Signing in to an existing profile claims nothing, except that a guest seat turning into a profile on `hello` claims that seat's own games (which also catches a game ending between sign-up and the reconnect).
- **Win streaks.** Two counts. The phone's own (`streak.ts`, `hooks/use-streak.ts`, kept in `fg:streak`) adds one when a game this phone's player is seated in is seen to end in their win and resets on anything else; `StreakBurst` celebrates from two in a row, and the home page's `StreakChip` shows the run. The leaderboard's (`leaderboard()` in `accounts.ts`) is per person per board, computed in SQL: each game is numbered by how many non-wins came up to it, so wins sharing a number are one run, and the current run is the one after the last non-win.
- **Offline results.** The phone's `LocalRoom` runs the same `finishedGame()` and queues a signed-in person's result in `fg:pending-results` with an id it makes up. `uploadResults()` (`net/accounts.ts`) sends the queue to `POST /api/results` on start-up, on the `online` event and as each game ends, only while that same profile is signed in. The server takes the person from the session, checks the game is one with computers at a size it allows and ended within a year (a future time from a fast clock is saved as now), and inserts with `INSERT OR IGNORE` on a unique `client_id`, so a resend saves nothing. `room_code` is `SOLO`, and with `bots ≥ 1` the result only ever lands on the "vs computers" board. Everything else is the phone's word.
- Everything else is served from **static assets**, the built web app with SPA fallback. That makes it one deploy, with a same-origin WebSocket.

## Room concepts

- **Room code.** 4 letters without I or O (`ROOM_CODE_ALPHABET` in `@fg/protocol`). The Worker reaches the room's Durable Object with `ROOM.getByName(code)`, one object per code. Seattle↔Pune round trips are ~200–300 ms whatever we do, which is fine for turn-based play.
- **Players** in seat order. A player has a token stored in localStorage, used to reclaim the seat after a refresh. A signed-in profile (`profileId`) also reclaims its own seat, from any device.
- **Host.** The effective host is the original host if online, otherwise the first online human.
- **Spectators.** They watch without a seat, and can `sit` between games.
- **Bots.** These are players with `bot: true`. `botStep` moves the bots that are in `activePlayers` through `GameDefinition.bot`, falling back to `skipAction`, and the move still goes through `act()`.
- **Chat and reactions** are room-level and don't bump `seq`.

## Web app

- **Profiles:** `components/who-is-playing.tsx` (pick your name + PIN, or add yourself; a guest's name is filled in), `net/accounts.ts` (fetch helpers, Bearer session), `storage.ts` (`fg:session`, `fg:me`; signing in also sets `fg:name`). `store/room.ts` adds the session to `hello`. A guest in a room can sign up any time with "Save my scores" (`routes/room/save-scores.tsx`): the store's `rejoin()` reconnects, and the next `hello` (seat token + session) turns the same seat into the profile, mid-game too. `routes/scores.tsx` is the leaderboard, your privacy switch and sign-out, and the admin's PIN resets.
- `routes/home.tsx` creates or joins a room, shows a collage of the games, and offers "Back to <game>" for the last room this device was in (`storage.ts`: `fg:last-room` and `fg:last-game`; Reset forgets name, last room and seat tokens). "Solo play" asks for a computer level and carries it to the room in the play intent (`play-intent.ts`), which sends `setBotLevel` before adding the computers. `routes/room/` is the room screen, one file per piece: `index.tsx` (name prompt, connect, layout), `header.tsx`, `players.tsx` (name chips, "viewing as"), `game-picker.tsx` (the lobby: game picker with picture panels from `games/art.tsx`, house rules, computers, start and rematch), `game-area.tsx` (the board, what's next, who's away), `undoable-game.tsx` and `shared.tsx` (small helpers).
- **Undo is a delay, not a rollback.** `UndoableGame` in `routes/room/undoable-game.tsx` holds an undoable move (the game's `undoLabel` in its `GameUi`) on the phone for 3.5 s with `components/undo-bar.tsx`; Undo drops it, ✕ or the timer sends it. The server never sees an undone move. Automated browsers default the delay to 0 (`undoDelayMs`, override with `fg:undo-ms`, which ⚙ Settings writes). A move a game marks `forced` (the only card that could be played) skips the bar; so does a quick third tap after a double tap (its click is swallowed so it doesn't queue the move again), and the Space bar.
- **Quick play is the client acting for you, never the server.** With the ⚙ Settings switch on (`hooks/use-quick-play.ts`, `fg:quick-play`), a game sends the moves its player would have to make anyway through `hooks/use-auto-action.ts`: rolling dice, passing when nothing fits, the only legal card or token move. Each game decides what qualifies in a pure helper (`qwixx/legal.ts` `quickMove`, `saripat/quick.ts`) and keys each decision on the view, so it is sent once. One tap also plays without the Confirm step. Read-only viewers never get it.
- **Keyboard shortcuts** come from `hooks/use-game-keys.ts`: one `keydown` listener per board, ignored in text fields, with modifiers, or while a dialog is open. ← → move a highlight through the moves available now (reusing the game's tap selection where it has one), Enter does it, and each game adds its own keys (R roll, P pass, 1/2 die). A board declares its keys once, as a `GameKeys` list (printed keys and what they do). `useGameKeys(list, handlers, enabled)` needs a handler for every entry, and the same list is the game's `shortcuts` in the shortcuts dialog, so the two can't drift. The room adds `UNDO_KEYS` (Space sends now, U/Esc undoes) and H/? (`components/shortcuts-dialog.tsx`). `keyBindings` throws if two shortcuts claim one key, and a test runs it over every game's list plus the room's keys.
- **Solo play offline: `net/local-room.ts`.** When Solo play can't reach the server (`navigator.onLine` false, or `POST /api/rooms` fails), the home page opens `/room/SOLO` (a code no server room can have: codes never contain O). The store then talks to a `LocalRoom` instead of a socket: it runs `@fg/room`'s `join`/`handle`/`botStep`/`stateFor` on the phone, moves computers with `setTimeout` paced by the shared `botWaitMs`, and keeps the `RoomState` in `fg:local-room` (loaded through `loadRoom()`, so a reload resumes the game). It emits the same `welcome`/`state`/`error` messages a socket would, a microtask later, so the room screen and boards don't know the difference; the header shows "On this phone", and chat and sharing are hidden. Only one person plays it, so every `hello` takes that person's seat. Online solo play still uses a server room; if that room (or any room) can't reach the server (no network, or 5 s without a connection), the game picker offers "Solo play on this phone" for games with computers. Server-authoritative play (rule 2) doesn't apply here: only the player could be cheated.
- **Opening with no network: `public/sw.js`.** A hand-written service worker, registered by `main.tsx` in production builds only. Page loads go to the network first and fall back to the cached app shell (the one `index.html`); `/assets/*` (content-hashed) are served from the cache first; `/api/*` is never touched. Each fresh shell caches the assets it names and drops those it no longer does, so one online visit after a deploy is enough. Offline (`hooks/use-online.ts`), the home page says so and offers only solo play and the game kept on this phone; the stored sign-in stands, since only a 401 signs a phone out.
- **`net/socket.ts`** is the reconnecting WebSocket: backoff with jitter, ping every 25 s, and a reconnect when the tab comes back online or visible. It drops anything from a socket it has already replaced. **`store/room.ts`** is the Zustand store holding the last snapshot. It keeps only snapshots newer than the one it holds (by `seq`, counted afresh after every `welcome`), and leaving a room clears its chat, reactions and their timers. Tests drive both with `net/fake-web-socket.ts`.
- **`storage.ts`** is everything the device remembers: one `KEYS` table of `fg:*` keys, each with a codec (text, flag, number, JSON), behind typed getters and setters. Seat tokens carry the date they were saved, a token older than 30 days is never sent and is dropped the next time any token is saved.
- **`games/shared/`** holds what the card games share: card faces and names (`cards.tsx`, built on `@fg/cards`; it never knows a game's rules), the fanned `Hand` (also used by Connect 5, with per-card badges and duplicate cards), the one-line action bar pieces (`action-bar.tsx`), and the trick-taking felt pieces — big card, trump badge, trump picker, felt height (`felt.tsx`). Board hooks shared by every game: `namesFor` ("You" vs real names, `names.ts`), `useTransient` (a change's events kept on screen for a few seconds, `use-transient.ts`), and `useScoreCard` (the score card opening by itself once per finished round, `use-score-card.ts`). Also `useTapToPlay` (`hooks/use-double-tap.ts`: tap selects, double tap or quick play plays) and `useModal` (`hooks/use-modal.ts`: a native `<dialog>` opened as a modal). Boards read quick play from their `quickPlay` prop, never `useQuickPlay()`, so read-only viewers get the right hints.
- **`games/<game>/ui.ts`** exports the game's `GameUi` (`games/types.ts`): its `Board` component (`GameProps`: `view`, `me`, `activePlayers`, `players`, `canAct`, `sendAction`, …), blurb, intro kind, "How to play" cards, shortcuts, house rules, `ownSeats` (it draws its own player strip, so the room hides its name chips while it's played) and `undoLabel`. **`games/registry.ts`** collects them in a `Record<GameId, GameUi | null>`, so a missing or misspelled id fails the type check; read one with `gameUi(id)`.
  - Player counts in the lobby and home page come from `player-counts.ts` (honours `playerCounts`).
  - Every game has a folder: `index.tsx` (the board) and `ui.ts`; tic-tac-toe has little more. Richer games (`qwixx/`) add with board pieces, `legal.ts` (highlights via `validate`) and `events.ts` (celebrations derived from consecutive snapshots).
- **Start-of-game show:** `components/game-intro.tsx`, mounted once in the room route, watches `room.status` and plays a ~3 s full-screen show only on a live `lobby`/`over` → `playing` change (never on a reload, a late join or a new round). The show (`components/intros/`) is picked from the game's pool (the game's `introKind`: cards, dice or board) seeded by the state's `seq`, so every phone at the table sees the same one. `pointer-events: none`, skipped for reduced motion or when ⚙ Settings → Game intros is off (`fg:intros`; automated browsers default it off, like the Undo time). Dev only: localStorage `fg:intro-preview=<id>` forces one show.
- **Shared pieces:** `components/confetti.tsx` and `hooks/use-frames.ts`, which drives the looping demos in the "How to play" cards.
- **Styling** uses Tailwind v4 tokens in `index.css` (`@theme`). Animations are CSS keyframes and CSS 3D, with no images or WebGL, and they respect reduced motion.
- **Dark mode** is the default. `data-theme` on `<html>` is set before first paint by a few lines in `index.html`, then by `hooks/use-theme.ts` (⚙ Settings → Dark mode, and the 🌙 button on home; `fg:theme`, which `public/welcome.html` shares). Under `[data-theme="dark"]`, `index.css` gives `paper`, `ink` and `card` dark values, and since the utilities read those variables, screens need no `dark:` classes. Use `bg-card` for a panel on paper, not `bg-white`. Things on the table (cards, dice, the Connect 5 board, the Qwixx rows, the game pictures) wear `keep-light`, which puts the light values back inside them. `night` and `cream` never change: use them for backdrops, banners, text on the felt or a game's colour, and any text on yellow (`bg-sun`).

## Testing and delivery

- **Unit tests:** `pnpm test` runs Vitest. Rules use a seeded `createTestCtx`, bots run seeded simulations and tournaments, and the room functions are covered too.
- **Server e2e:** `apps/server/e2e/` boots the real Worker on local workerd.
- **Games are tested without a browser.** `room.test.ts` plays every registered game to the end through the room's pure functions. `apps/server/e2e/games.e2e.test.ts` boots the real Worker with wrangler's `createTestHarness` (in-memory storage, D1 migrations applied, `BOT_PACE=0`) and drives each game over WebSockets with a shared `Client` (`e2e/client.ts`). Game and room screens have component tests (Vitest + happy-dom + Testing Library), rendered from real `viewFor()` states via `apps/web/src/test/render-game.tsx`.
- **Architecture guardrails:** `apps/server/e2e/architecture.test.ts` reads the source and fails on ambient randomness or time, Cloudflare/React/Node imports, or browser globals (`window.`, `document.`, `localStorage.`…) in `packages/*`; on a `@fg/game-*` import in `apps/server`; when the registry and the game packages disagree; on a source file over 500 lines in `apps/web/src` or 700 elsewhere; on `localStorage` outside `storage.ts`; or on a board importing `use-quick-play` (CLAUDE.md, "Design rules").
- **Copy detection:** `pnpm lint` runs jscpd (`.jscpd.json`) over the non-test TypeScript in `apps/` and `packages/`. The clones that existed when it was added are listed in `.jscpd-baseline.json`; any other copy of 50+ tokens fails lint, and so CI. Removing a listed copy and running `pnpm dupes:baseline` shrinks the list.
- **Unused code:** `pnpm lint` then runs knip with no config (it reads the pnpm workspaces and each package's entry points). It fails on an export no other file imports, a file nothing imports, or a dependency nothing uses. Tests count as users, so an export kept only for a test is fine.
- **Browser tests:** `pnpm test:browser` runs `apps/web/e2e/smoke.browser.ts`: one functional Playwright test per game (start, one real move, it comes back). See [`TESTING.md`](TESTING.md) for what each layer owns.
- **CI:** GitHub Actions runs lint, typecheck, test and build. A PR also runs the browser tests and then merges itself and deletes its branch (drafts and forks don't; Dependabot only for small or security updates). Then, on `master`, it deploys to staging, runs the browser tests against staging, and deploys to production. If production's migrations or smoke test fail, the job rolls the Worker back to the version that was live before (code and assets only, not data).

## Adding a game (checklist)

1. **Rules package.** Create `packages/games/<id>/` (`@fg/game-<id>`) exporting one named `GameDefinition` with `setup`, `activePlayers`, `validate`, `apply`, `viewFor`, `result` and `actionSchema`.
   - Optional hooks: `skipAction`, `bot`, `openInformation`, `allowSpectators`, `optionsSchema` (house rules; the room parses `start.options` with it, refuses misfits with `BAD_OPTIONS`, passes the result to `setup()` and keeps it in `room.game.options` for rematches), `playerCounts` (when only some sizes between min and max work; the room refuses the rest with `WRONG_PLAYER_COUNT`), `stateVersion` (bump when the saved State changes shape incompatibly), `botPauseMs`, `restartRound`.
   - Tests go next to the source.
2. **Server side.** Register it in `packages/games/registry.ts`, add it to `packages/games/package.json`, and update `registry.test.ts`. Add `<id>: null` to `gameUis` in `apps/web/src/games/registry.ts`: the web type check insists on every game.
3. **Web side.**
   - Add the dependency in `apps/web/package.json`.
   - Put the component in `apps/web/src/games/<id>`. A card game reuses `games/shared/` (card faces, fanned hand, action bar, felt pieces).
   - Give it a `games/<game>/ui.ts` and put it in `gameUis` in `apps/web/src/games/registry.ts`. Until then its entry there is `null`, which keeps it off the home page and out of the lobby, so a game's rules can ship before its screen. House rules (if the game has an `optionsSchema`) go in its `GameUi.options`: the lobby shows them as switches, remembers the host's choice per game in localStorage (`fg:options:<id>`), and sends it with `start` ("Solo play" too).
4. **Docs.** Add a §2 entry and milestones to `PLAN.md` (each deleted once done), add rule choices to `DECISIONS.md`, and update this file if a new cross-cutting mechanism was needed.
