# PLAN.md — Family Board Games (Qwixx, Badam Saat)

## 1. Goals

- Play **Qwixx** online with family (2–5 players) across India and the US, in a phone or desktop browser.
- Learn: WebSockets, Cloudflare Workers + Durable Objects, and later iOS via Expo.
- Stay on free tiers (Cloudflare Workers Free plan).
- Design a small, reusable **game framework** so new games are just a rules module + a UI component.

Non-goals for MVP: accounts/login, matchmaking, persistence of finished games. (Computer players came later: M8.)

## 2. Architecture overview

```
 Browser (React)  ──WebSocket──►  Worker (Hono router)
                                      │  /api/rooms        (POST: create room)
                                      │  /api/rooms/:code/ws  (upgrade → forward to DO)
                                      ▼
                              GameRoom Durable Object  (one per room code)
                                - holds RoomState (seats, game state, seq, chat)
                                - accepts WebSockets via Hibernation API
                                - validates + applies actions via GameDefinition
                                - persists RoomState to DO storage after each change
                                - broadcasts per-player views
```

- Room code: 4–5 uppercase letters, no ambiguous characters (no I, O, 0, 1). The DO id is `env.ROOM.idFromName(code)`.
- Latency: Seattle↔Pune RTT is ~200–300 ms no matter what; fine for turn-based play. Optionally pass `locationHint: "apac"` when getting the DO stub so the room lives near the majority of players.
- The web app is built by Vite and served as **static assets by the same Worker** (`assets` in `wrangler.jsonc`), so it's one deploy and the WebSocket is same-origin.

## 3. Repo layout

```
.
├─ apps/
│  ├─ server/                 # Cloudflare Worker + GameRoom Durable Object
│  │  ├─ src/index.ts         # Hono app, routes, DO export
│  │  ├─ src/game-room.ts     # Durable Object class
│  │  └─ wrangler.jsonc
│  └─ web/                    # React + Vite
│     ├─ src/net/socket.ts    # reconnecting WS client
│     ├─ src/store/room.ts    # Zustand store
│     ├─ src/routes/          # Home (create/join), Room
│     └─ src/games/           # per-game React components (tictactoe, qwixx)
├─ packages/
│  ├─ engine/                 # GameDefinition, ctx, helpers (pure TS)
│  ├─ protocol/               # message types + Zod schemas
│  └─ games/
│     ├─ tictactoe/
│     ├─ qwixx/
│     ├─ badam-saat/
│     └─ registry.ts          # { tictactoe, qwixx, badamSaat } keyed by gameId
├─ docs/ (PLAN.md, ARCHITECTURE.md, DECISIONS.md)
├─ CLAUDE.md
├─ biome.json
├─ pnpm-workspace.yaml
├─ turbo.json
└─ tsconfig.base.json
```

Package names: `@fg/engine`, `@fg/protocol`, `@fg/game-tictactoe`, `@fg/game-qwixx`, `@fg/games` (registry), `@fg/server`, `@fg/web`.

## 4. Engine interface (`packages/engine`)

Designed around Qwixx: **several players may act at once**, games have **phases**, and some need **randomness**.

```ts
export type PlayerId = string;

export interface GameCtx {
  /** Uniform float in [0, 1). Server supplies crypto-backed RNG; tests supply a seeded one. */
  random(): number;
  /** Epoch ms. */
  now: number;
}

export interface GameResult {
  over: boolean;
  /** Final ranking or winners, present when over. */
  winners?: PlayerId[];
  scores?: Record<PlayerId, number>;
}

export interface GameDefinition<State, Action, View = State, Options = unknown> {
  id: string;                     // "tictactoe" | "qwixx"
  name: string;
  minPlayers: number;
  maxPlayers: number;

  setup(players: PlayerId[], ctx: GameCtx, options?: Options): State;

  /** Players allowed to act right now (may be several — Qwixx white-sum phase). */
  activePlayers(state: State): PlayerId[];

  /** null if legal, otherwise a human-readable reason. Must be pure. */
  validate(state: State, action: Action, by: PlayerId): string | null;

  /** Pure reducer. Only called after validate() returned null. */
  apply(state: State, action: Action, by: PlayerId, ctx: GameCtx): State;

  /** What a given player is allowed to see (hide secret info here). */
  viewFor(state: State, player: PlayerId): View;

  result(state: State): GameResult;

  /** Zod schema for this game's actions — server validates the shape before calling validate(). */
  actionSchema: import("zod").ZodType<Action>;
}
```

Helpers to include: `createSeededRandom(seed)` for tests, `rollDie(ctx, sides = 6)`, `shuffle(items, random)` (M9).

Optional hooks added later: `skipAction` (M7), `bot` (M8), `openInformation`, and `allowSpectators?: boolean` (M9, default true). When `allowSpectators` is false, nobody may join or watch while that game is in progress.

## 5. Wire protocol (`packages/protocol`)

All messages are JSON with a `type` field. Every inbound message is Zod-validated.

Client → server:

| type     | payload                                  | notes |
|----------|------------------------------------------|-------|
| `hello`  | `{ name: string, token?: string }`       | first message after connect; `token` reclaims a seat |
| `start`  | `{ gameId: string, options?: unknown }`  | host only, in lobby |
| `action` | `{ action: unknown }`                    | validated with the game's `actionSchema` |
| `chat`   | `{ text: string }`                       | max 300 chars (milestone 7) |
| `rematch`| `{}`                                     | host only, after game over |
| `addBot` | `{}`                                     | host only, between games (M8) |
| `removeBot` | `{ playerId }`                        | host only, between games (M8) |
| `setBotLevel` | `{ level: "easy" \| "medium" \| "hard" }` | host only, between games; one level for every bot in the room (M8) |

Server → client:

| type       | payload | notes |
|------------|---------|-------|
| `welcome`  | `{ playerId, token, roomCode }` | client stores `token` in localStorage keyed by room code |
| `state`    | `{ seq, room: { code, hostId, players: [{id,name,connected}] , status: "lobby" \| "playing" \| "over" }, gameId?, view?, activePlayers?, result? }` | full snapshot every time |
| `error`    | `{ code, message }` | e.g. `ILLEGAL_ACTION`, `NOT_HOST`, `ROOM_FULL` |
| `chat`     | `{ from, text, at }` | |

Reconnect rule: on reconnect the client sends `hello` with its token; server re-binds the seat and sends a fresh `state`. Because every `state` is a full snapshot, no replay is needed.

## 6. Server (`apps/server`)

- **Hono routes**
  - `POST /api/rooms` → generate code, return `{ code }`.
  - `GET /api/rooms/:code/ws` → require `Upgrade: websocket`, forward the request to the DO stub.
  - Everything else → static assets (the built web app), with SPA fallback to `index.html`.
- **GameRoom Durable Object**
  - Use `this.ctx.acceptWebSocket(ws)` (Hibernation API), handle `webSocketMessage`, `webSocketClose`, `webSocketError`.
  - Store `{ playerId }` per socket with `ws.serializeAttachment()` so it survives hibernation.
  - Persist `RoomState` with `this.ctx.storage.put("room", state)` after every change; load in the constructor via `this.ctx.blockConcurrencyWhile`.
  - On `action`: parse with protocol schema → parse `action` with game's `actionSchema` → `validate` → `apply` (with crypto-backed `ctx.random`) → `seq++` → persist → broadcast `viewFor` to each socket.
  - Mark players `connected: false` on close; keep their seat.
  - Optional: a DO alarm deletes room storage after 24h idle.
- `wrangler.jsonc` needs: the DO binding (`ROOM` → `GameRoom`), a migration with `new_sqlite_classes: ["GameRoom"]` (required for Free plan), and `assets: { directory: "../web/dist", not_found_handling: "single-page-application" }`.

## 7. Web (`apps/web`)

- Routes: `/` (enter name, Create room / Join with code), `/room/:code`.
- `socket.ts`: connect to `/api/rooms/:code/ws` (same origin; in dev, Vite proxies `/api` to wrangler dev on 8787 with `ws: true`), auto-reconnect with exponential backoff + jitter, send `hello` with stored token on every (re)connect.
- Zustand store holds last `state` message, connection status, chat log, last error.
- Room screen: player list with connected dots, host-only "Start game" (choose game), the game component, error toast, (later) chat panel.
- Game components get `{ view, me, activePlayers, sendAction }` props — they never touch the socket directly.
- Mobile-first layout; must be usable on an iPhone in portrait. Add a basic PWA manifest.

## 8. Games

### 8.1 Tic-tac-toe (architecture smoke test)

- 2 players. State: `board: (PlayerId | null)[9]`, `turn: PlayerId`, `winner`, `draw`.
- Action: `{ type: "place", cell: 0..8 }`.
- Tests: legal move, occupied cell, wrong turn, win rows/cols/diagonals, draw.

### 8.2 Qwixx (2–5 players)

**Components**
- Dice: 2 white (W1, W2), red, yellow, green, blue.
- Each player's sheet has 4 rows of 11 numbers:
  - red, yellow: 2 → 12 (left to right)
  - green, blue: 12 → 2 (left to right)
- 4 penalty boxes per player.

**Turn structure** (active player rotates clockwise / by seat order)
1. **Roll phase** — active player sends `roll`. Server rolls all dice still in play (dice of locked colors are removed).
2. **White phase (everyone, simultaneously)** — every player, including the active player, may cross off the **sum of the two white dice** in any one *unlocked* row, or pass. Phase ends when all players have submitted (`markWhite {color}` or `passWhite`).
3. **Color phase (active player only)** — the active player may cross off **one white die + one colored die** of the same color, in that color's row, or pass. (`markColor {white: 0|1, color}` or `passColor`).
4. **Penalty** — if the active player crossed off nothing in phases 2 *and* 3, they take one penalty.
5. Resolve locks / end check, then the next player becomes active and we go back to the roll phase.

**Marking rule:** marks in a row must go strictly left to right. You may skip numbers, but skipped numbers can never be marked later.

**Locking a row**
- The last number of a row (12 for red/yellow, 2 for green/blue) may be crossed off **only if that player already has at least 5 marks in that row**.
- Crossing it off also earns the **lock**, which counts as **one extra mark** for scoring. That row is then closed for everyone and its colored die is removed from the game.
- Implementation note: **apply white-phase locks at the end of the white phase**, so several players marking the same last number in the same white phase can all lock it legitimately. A row locked in the white phase is closed for the color phase of that turn.

**Game end** — after the current roll is fully resolved, the game ends if **any player has 4 penalties** or **two (or more) rows are locked**.

**Scoring**
- Per row: `n` marks (lock included) score `n*(n+1)/2` → 1, 3, 6, 10, 15, 21, 28, 36, 45, 55, 66, 78.
- Each penalty: −5.
- Highest total wins (ties share the win).

**State sketch**
```ts
type Color = "red" | "yellow" | "green" | "blue";
interface Sheet { rows: Record<Color, number[]>; locks: Record<Color, boolean>; penalties: number }
interface QwixxState {
  seats: PlayerId[];
  activeIndex: number;
  phase: "roll" | "white" | "color" | "over";
  dice: { w1: number; w2: number } & Partial<Record<Color, number>>;
  lockedRows: Color[];
  sheets: Record<PlayerId, Sheet>;
  whiteSubmitted: PlayerId[];         // who has acted in the white phase
  activeMarkedThisTurn: boolean;      // for penalty rule
  pendingLocks: { player: PlayerId; color: Color }[];
}
```
`activePlayers()` returns: roll → [active]; white → everyone not in `whiteSubmitted`; color → [active].

**Required unit tests (Vitest, seeded RNG)**
- left-to-right rule and skipped numbers
- green/blue descending order
- lock requires ≥5 prior marks; lock counts as an extra mark
- two players locking the same row in the same white phase
- locked color die is not rolled; locked row can't be marked
- active player penalty only when they marked nothing in both phases
- non-active players never take penalties
- end on 4th penalty; end on second locked row (including two locks in one roll)
- scoring table and penalties

**Qwixx UI**
- Your own sheet big and tappable; other players' sheets compact (collapsible) below.
- Dice shown with colors; legal cells highlighted based on current phase (use `validate` client-side only for highlighting).
- Clear "Waiting for: Asha, Ravi…" indicator during the white phase.
- Pass button for each phase; end-of-game score table.

### 8.3 Badam Saat (3–4 players, family "call-out" variant)

Sevens with house rules. The game has hidden hands and **no spectators**, and allows 1–3 computer players.

**Deal**
- One 52-card deck.
- 4 players get 13 cards each.
- With 3 players, one random **K or A** is taken out face-down and everyone gets 17. The removed card stays hidden until the round ends, and its suit simply stops one short.

**Play**
- The holder of **7♥** starts. Their only legal move is 7♥.
- On your turn, play one legal card or **pass**. A legal card is:
  - the 7 of a suit that isn't open yet, or
  - the card directly below the low end of an open suit (down to A), or directly above its high end (up to K).
- **You may pass even if you hold a legal card.** The server secretly records each card that was playable at that moment as a **hold-back** `(player, card)`.

**Calling**
- At any time during play, not just on your turn, any player may call `(target, card)` on a card the target has played, meaning "you held this card back".
- **True:** every other player, the caller included, picks 1 card from their own hand and gives it to the target. Play pauses (`give` phase) until all gifts are in. Only the giver and the receiver see which card was given.
- **False:** no penalty for now. The `call` branch in `apply` is where a penalty would go.
- Each `(target, card)` pair can be called once. Results are public.
- The board shows who played each card, which is what makes a call possible ("they passed when 8♠ was down, then later played 9♠").

**Round end and scoring** (changed in M14)
- A round ends the instant someone empties their hand. That player wins the round and scores 0.
- Everyone else scores each remaining card by its **distance from 7**, so the ends are costliest:

  | rank | 7 | 6 / 8 | 5 / 9 | 4 / 10 | 3 / J | 2 / Q | A / K |
  |------|---|-------|-------|--------|-------|-------|-------|
  | pts  | 0 | 1     | 2     | 3      | 4     | 5     | 6     |

- All hands and the removed card are then revealed, and the score card pops up.
- Each player taps Ready to deal the next round (bots are ready at once; the host can Skip an offline player).
- **No fixed number of rounds.** Between rounds any player can tap **End game**. The lowest total wins, and ties share the win.

**State sketch**
```ts
type Suit = "S" | "H" | "D" | "C";
type Card = `${Suit}${"A"|"2"|…|"10"|"J"|"Q"|"K"}`;
interface BadamState {
  seats: PlayerId[]; round: number; phase: "play" | "give" | "roundOver" | "over"; turn: number;
  hands: Record<PlayerId, Card[]>; removed: Card | null;
  lanes: Record<Suit, { low: number; high: number } | null>; playedBy: Partial<Record<Card, PlayerId>>;
  holdbacks: Record<PlayerId, Card[]>;          // SECRET — never sent to clients
  called: string[];                             // "player|card"
  give: { target: PlayerId; waiting: PlayerId[] } | null;
  log: PublicEvent[];                           // play / pass / call / give (gift card hidden) / round end
  ready: PlayerId[]; roundScores: Record<PlayerId, number>[]; totals: Record<PlayerId, number>;
}
```
- **Actions:** `play{card}`, `pass`, `call{target, card}`, `give{card}`, `ready`, `finish`.
- **`activePlayers()`:**
  - play phase: the player on turn
  - give phase: givers who haven't given yet
  - roundOver phase: players who aren't ready
- **Bots** see only `viewFor(state, bot)`, so they never peek at hold-backs. They infer suspects from the public log and make their calls on their own turn.

**Required unit tests**
- Deal for 3 and 4 players (the removed card is only ever a K or A, and stays hidden).
- 7♥ opener.
- Lane legality up and down, including the ends.
- Pass records exactly the playable cards.
- True and false calls; a repeat call is rejected.
- Gifts move cards and are hidden from third parties.
- Round ends on an empty hand, with distance-from-7 scoring.
- Open-ended rounds, `finish`, and the winner, including ties.
- `viewFor` leaks no hold-backs, other hands or removed card.
- No mutation of the previous state.

**UI**
- **Felt table** with four suit lanes. Each lane has a large SVG suit emblem: dim with a padlock until its 7 is played, then it bursts into colour.
- Cards fan out from the 7, and the next playable slots shimmer.
- Each card shows a dot marking who played it.
- Played cards fly in from the player's seat. A completed suit gets a gold sweep. With 3 players, a face-down mystery card flips at round end.
- Opponents appear as card-back fans with counts and a turn ring.
- Your own hand shows legal cards lifted.
- Tap a played card to call its owner on it.
- A modal lets you pick a gift card.
- A round summary shows the revealed hands and running totals.

## 9. Milestones

Each milestone ends with `pnpm lint && pnpm typecheck && pnpm test` passing and a short summary. Stop after each one for review.

- **M0 — Scaffold.** pnpm workspace, Turborepo, Biome, base tsconfig, empty packages/apps wired together, `pnpm dev` runs wrangler dev + Vite. README with setup steps.
  *Accept:* `pnpm dev` serves a "hello" page that calls a `/api/health` route.
- **M1 — Engine + tic-tac-toe rules.** `@fg/engine` interface + helpers, `@fg/game-tictactoe` with tests, registry.
  *Accept:* tests green.
- **M2 — Protocol + GameRoom DO.** Zod schemas, room create route, WebSocket upgrade, hello/welcome, lobby, start, action, broadcast, persistence, reconnect via token.
  *Accept:* a Vitest (or script) using two WebSocket clients against `wrangler dev` plays a full tic-tac-toe game.
- **M3 — Web client.** Home + Room screens, reconnecting socket, Zustand store, tic-tac-toe UI.
  *Accept:* two browser tabs (one incognito) play tic-tac-toe; refreshing a tab rejoins the same seat.
- **M4 — Deploy.** `pnpm deploy` to Cloudflare (Workers Free plan), web served as static assets.
  *Accept:* play tic-tac-toe between a laptop and a phone on the public URL.
- **M5 — Qwixx rules.** `@fg/game-qwixx` with the full test list above.
  *Accept:* tests green; no UI yet.
- **M6 — Qwixx UI.** As described in 8.2.
  *Accept:* a 3-tab local game plays to completion with correct scores.
- **M7 — Polish.** Chat, rematch, "your turn" cue (title flash/vibration), connection indicator, room idle cleanup alarm.
- **M8 — Computer players.** Host adds 1–4 bots in the lobby (any mix with humans), one difficulty per room (Easy / Medium / Hard). Qwixx only, through the optional `GameDefinition.bot` hook; the server moves bots from the Durable Object alarm, with a short "thinking" pause plus time for the dice animation.
  *Accept:* solo vs 4 Hard bots plays to the end; bots-only simulations of every level always move legally; Hard outscores Medium outscores Easy on average.
- **M9 — Badam Saat rules.**
  - `@fg/engine` gets `shuffle` and `allowSpectators`.
  - `@fg/game-badam-saat` with the 8.3 test list, registered in the registry.
  - The room refuses mid-game joiners and spectators (`NO_SPECTATORS`) for games with `allowSpectators: false`.
  *Accept:* tests green; no UI yet.
- **M10 — Badam Saat UI.** As described in 8.3, with "How to play" cards and a Playwright test (3 phones).
  *Accept:* a 3-player local game plays a full round. Calls, gifts and the round summary work, and a 4th joiner mid-game is refused.
- **M11 — Badam Saat computer players.** Easy, Medium and Hard bots that use only public information plus their own hand. The lobby keeps 3–4 seats (1–3 bots).
  *Accept:* bots-only simulations always move legally and finish 7 rounds. Hard beats Medium beats Easy on average, and a Hard bot catches a deliberate hold-back.
- **M12 — Badam Saat double-tap.** Double-tap a glowing card in your hand to play it at once, skipping the confirm bar (and double-tap to give a card when you owe one). Double-tap a glowing slot on the table to play the card that fits there, if you hold it. A single tap still selects and confirms as before. Double-tap is detected in code (two taps on the same card within ~400 ms), since iOS doesn't reliably fire `dblclick`, and the cards use `touch-action: manipulation` so the second tap doesn't zoom.
  *Accept:* unit tests for the double-tap helper; Playwright opens the round by double-tapping 7♥.
- **M13 — Badam Saat big-card table.** For older players: bigger cards, less text.
  - Each suit lane shows the 7 on its own in the middle, with 6, 5, 4… stacked on its left and 8, 9, 10… stacked on its right. Only the end card of each stack shows in full (with the edges of the cards beneath and its player dot), so the cards can be much bigger. A glowing slot marks the next card on each side.
  - Tapping a stack opens it to show every card in it, so buried cards can still be called.
  - The seat cards with names go. Opponents show as small coloured discs with a card count and a ring on whoever is on turn. The recent-moves list shrinks to one line.
  *Accept:* a 3-phone Playwright game opens a lane, sees the stacks, and calls a card from an opened stack.
- **M14 — Badam Saat open-ended scoring and score card.**
  - The first player to empty their hand wins the round and scores 0. Everyone else scores, for each card left, how far it is from 7 (7 = 0, 6/8 = 1 … A/K = 6).
  - There's no fixed number of rounds. After each round, players deal the next one or anyone taps **End game**. Lowest total wins; ties share the win.
  - A **Scores** button on the table opens a score card pop-up (round by round, with totals) at any time. It opens by itself at the end of each round.
  *Accept:* unit tests for the new points, open-ended rounds and `finish`; bots-only simulations still move legally.
- **M15 — Badam Saat one-screen phone layout.** On a phone the table, the action bar and your hand all fit on one screen during play.
  - The players and the Scores button move to a dock along the bottom, between the reactions and chat buttons. It shows each player's colour disc and cards left, and the player the game is waiting on is lifted and ringed.
  - Your hand is one fan, as you'd hold it, with suits ordered ♠ ♥ ♣ ♦ so black and red alternate. On your turn playable cards lift out of the fan and glow, and the rest dim slightly. Otherwise the whole hand rests greyed out.
  - The action bar is one fixed-height line during play. Table cards size themselves from the screen height.
  *Accept:* on an iPhone 13 screen (390×664) table, action bar and hand are all visible without scrolling; browser tests double-tap cards in the fan.
- **Later.** Expo iOS app reusing `packages/*`; Playwright multi-player e2e; GitHub Actions CI + deploy.
