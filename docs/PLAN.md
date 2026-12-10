# PLAN.md — Family Board Games (Qwixx, Badam Saat)

## 1. Goals

- Play **Qwixx** online with family (2–5 players) across India and the US, in a phone or desktop browser.
- Learn: WebSockets, Cloudflare Workers + Durable Objects, and later iOS via Expo.
- Stay on free tiers (Cloudflare Workers Free plan).
- Design a small, reusable **game framework** so new games are just a rules module + a UI component.

Non-goals for MVP: accounts/login, matchmaking, persistence of finished games. (Computer players came later: M8; family profiles and a leaderboard: M35.)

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
| `setPace` | `{ fast: boolean }` | a seated person's own "fast computers" preference; bots hurry only when every person seated has it on |
| `hurry` | `{}` | Space bar: the bot that's thinking moves now. Ignored unless the sender is the only person seated |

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

### 8.3 Badam Saat (3–4 players)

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
- **You must play if you can.** A pass is refused while any card in your hand is legal. (Changed 2026-12-08: the earlier "pass anytime" rule, with calls and gifts, is gone.)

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
  seats: PlayerId[]; round: number; phase: "play" | "roundOver" | "over"; turn: number;
  hands: Record<PlayerId, Card[]>; removed: Card | null;
  lanes: Record<Suit, { low: number; high: number } | null>; playedBy: Partial<Record<Card, PlayerId>>;
  log: PublicEvent[];                           // play / pass
  ready: PlayerId[]; roundScores: Record<PlayerId, number>[]; totals: Record<PlayerId, number>;
}
```
- **Actions:** `play{card}`, `pass` (only when nothing fits), `ready`, `finish`.
- **`activePlayers()`:**
  - play phase: the player on turn
  - roundOver phase: players who aren't ready
- **Bots** see only `viewFor(state, bot)`, so they never peek at other hands.

**Required unit tests**
- Deal for 3 and 4 players (the removed card is only ever a K or A, and stays hidden).
- 7♥ opener.
- Lane legality up and down, including the ends.
- Pass is refused while a card fits, allowed when none does.
- Round ends on an empty hand, with distance-from-7 scoring.
- Open-ended rounds, `finish`, and the winner, including ties.
- `viewFor` leaks no other hands or removed card.
- No mutation of the previous state.

**UI**
- **Felt table** with four suit lanes. Each lane has a large SVG suit emblem: dim with a padlock until its 7 is played, then it bursts into colour.
- Cards fan out from the 7, and the next playable slots shimmer.
- Each card shows a dot marking who played it.
- Played cards fly in from the player's seat. A completed suit gets a gold sweep. With 3 players, a face-down mystery card flips at round end.
- Opponents appear as card-back fans with counts and a turn ring.
- Your own hand shows legal cards lifted.
- Pass shows only when nothing in your hand fits.
- A round summary shows the revealed hands and running totals.

### 8.4 5-3-2 (exactly 3 players, trick-taking with targets)

Also called Teen-Do-Paanch. Rules from pagat.com ("3-2-5"), with family choices noted. Hidden hands, so **no spectators**; 1–2 computer players allowed.

**Deck** — 30 cards: A K Q J 10 9 8 of every suit, plus 7♥ and 7♠. Aces are high: A K Q J 10 9 8 7.

**Roles** — one player deals. Going round the table from the dealer, the next player must win **5** tricks (they pick trumps and lead first), the one after them **3**, and the dealer **2**. That's all 10 tricks. The deal moves one seat on each round, so the roles rotate (the 5 becomes the dealer's 2, and so on). The first dealer is drawn at random.

**Deal and trumps**
- Everyone gets 5 cards. The 5-trick player looks at theirs and **names trumps**. Then the other 5 cards each are dealt (pagat deals 3 then 2; online there's no difference).
- While trumps are being chosen, every player sees only their first 5 cards.

**Pulling** (from round 2 on) — before play, last round's results are settled:
- Everyone who won more than their target **pulls** one card per extra trick from someone who fell short (who loses one card per missing trick).
- A pull: the short player's cards are shown **face down** in a random order; the puller taps one and takes it. Then the puller gives back any card they don't want — even the one just taken — but may not empty a suit (at least 1 of it must stay). Each pull reshuffles the victim's cards face down. Only those two players see which cards moved.
- Order: pullers go 5-player, 3-player, dealer; each pulls from the dealer first, then the 3-player, then the 5-player (pagat's order).

**Play** — the 5-trick player leads. Follow suit if you can; otherwise play anything (no need to trump or overtrump). Highest trump wins, else the highest card of the suit led. The winner leads next.

**Scoring** (family choice) — each round scores **tricks won minus target**: making your target exactly is 0, each extra trick +1, each missing trick −1. (Pagat just counts tricks, but that favours whoever happened to be the 5-player more often.) As in Badam Saat there's no fixed number of rounds: after each round everyone taps Ready, or anyone taps **End game**. The highest total wins; ties share it.

**State sketch**
```ts
type Phase = "trump" | "pull" | "play" | "roundOver" | "over";
interface FiveState {
  seats: PlayerId[]; round: number; phase: Phase; dealer: number; turn: number;
  hands: Record<PlayerId, Card[]>; firstFive: Record<PlayerId, Card[]>; trump: Suit | null;
  pull: { steps: { taker: PlayerId; victim: PlayerId }[]; faceDown: Card[]; taken: Card | null } | null; // faceDown SECRET
  trick: { by: PlayerId; card: Card }[]; tricks: Record<PlayerId, number>;
  log: LogEvent[];                 // trump / take / give (cards hidden from third parties) / trick
  ready: PlayerId[]; roundScores: Record<PlayerId, number>[]; totals: Record<PlayerId, number>; lastRound: RoundResult | null;
}
```
- **Actions:** `trump{suit}`, `take{index}`, `give{card}`, `play{card}`, `ready`, `finish`.
- **`activePlayers()`:** trump → 5-player; pull → the current puller; play → player on turn; roundOver → not ready.

**Required unit tests** — 30-card deck and 10-card hands; targets per role and their rotation; only 5 cards visible while choosing trumps; follow-suit and trick winner (trump, off-suit, led suit); 10 tricks end the round with tricks − target scoring; pull schedule (one and two pullers, order); take is face-down and the give-back (any card, the taken one included, never a suit's last card); views hide other hands, the face-down order and third-party pull cards; `finish` and ties; no mutation.

**UI** (phones, older players)
- Big cards, few words. The 5 / 3 / 2 target sits on each player's disc with a tick for each trick won, so "how am I doing" is a glance.
- The trick in the middle of a felt table, each card placed toward the player who played it; the finished trick lingers, then slides to the winner.
- A big trump badge always visible. Choosing trumps: four large suit buttons under your 5 cards.
- Pulling: a full-width panel that says in plain words what's happening ("You won 2 extra — pick 2 cards from Ravi"), face-down cards to tap, then "Give one back" with only the allowed cards lit.
- Same patterns as Badam Saat: fanned hand with legal cards lifted, double-tap to play, one-line action bar, bottom dock, score card pop-up.

### 8.5 Mendicot / Dehla Pakad (4 players in 2 teams)

Rules from pagat.com ("Dehla Pakad"), with family choices noted. Hidden hands, so **no spectators**; 1–3 computer players allowed.

**Teams** — partners sit opposite: seats 1 & 3 against seats 2 & 4. Play goes to the right, so turns alternate between the teams.

**Deck and deal** — 52 cards, Aces high. The dealer deals 5 each; the player after the dealer looks at theirs and **names trumps** (pagat's method 2; family choice, the same flow as 5-3-2). Then 8 more each (13 in all). While trumps are chosen everyone sees only their first 5. The trump-maker leads.

**Play** — follow suit if you can, otherwise play anything. Highest trump wins, else the highest card of the suit led. The winner leads next.

**The centre pile** — won tricks are not taken straight away; they go into a pile in the middle. When the **same player wins two tricks in a row**, they take the whole pile for their team. After a take the next trick starts a fresh pile, so it needs two more wins in a row. Two wins in a row by partners don't count. Whoever wins the **last trick** takes whatever is left.

**Winning a hand** — it's all about the **four tens** ("dehla pakad" = catch the tens):
- The dealing team needs 3 tens. The other team needs only 2 (so a 2–2 split goes to the non-dealers).
- All 4 tens is a **Kot**. **Seven hands in a row** by one team is also a Kot, and either kind of Kot starts the run count again.
- Next dealer: if the dealing team won, the deal passes to the right. If the other team won, the same dealer deals again. If the other team won a Kot on tens, the dealer's partner deals.
- No fixed length (family choice, like the other games): after each hand everyone taps Ready, or anyone taps **End game**. Most Kots wins, then most hands won; a tie after that is shared.

**State sketch**
```ts
type Phase = "trump" | "play" | "handOver" | "over";
interface MendiState {
  seats: PlayerId[]; hand: number; phase: Phase; dealer: number; turn: number;
  hands: Record<PlayerId, Card[]>; firstFive: Record<PlayerId, Card[]>; trump: Suit | null;
  trick: Play[]; pile: Card[]; pileTricks: number; streak: PlayerId | null;  // last winner in this pile
  taken: [Card[], Card[]]; tricksTaken: [number, number];                  // per team
  log: LogEvent[]; ready: PlayerId[];
  results: HandResult[]; kots: [number, number]; run: { team: 0 | 1; count: number } | null;
}
```
- **Actions:** `trump{suit}`, `play{card}`, `ready`, `finish`.

**Required unit tests** — teams and turn order; 5 visible while choosing trumps, then 13; follow suit and trick winner; the pile: two in a row by one player takes it, partners don't, a fresh pile after a take, the last trick takes the rest; hand winner by tens for dealing and non-dealing teams (incl. 2–2); Kot on 4 tens and on 7 in a row, and the run reset; next dealer in each case; views hide other hands; `finish`, ranking and ties; no mutation.

**UI** (phones, older players) — your partner across the felt, opponents left and right; the trick in the middle and the centre pile in the corner showing how many tricks and **which tens** are in it, with a 🔥 on whoever won the last trick ("takes the pile if they win again" in the action bar). The dock has one panel per team: its players, tens caught this hand out of the tens it needs ("1/3 tens"), and Kots. It leaves room at the sides for the room's reactions and chat buttons, so 📋 Scores sits on the felt header. Same patterns as 5-3-2: trump badge, trump picker on the felt, fanned hand with legal cards lifted, double-tap, one-line action bar, hand summary in place of the felt, score card. Banners only for a pile taken with tens in it, a Kot, and the winner.

### 8.6 Saripat / Chausar (2–4 players, race game on a cross-shaped board)

Rules from the Kokankanya Saripat set (kokankanya.com/product/saripat), which describes it as "similar to modern day ludo, with some changes in the rules". Where the page is silent we follow Ludo; family choices are noted. Nothing is hidden, so spectators are welcome and "view as" works.

**Board** — a cross: a 3×3 centre ("home") with four arms of 3 columns × 8 squares. Drawn on a 19×19 grid with arm 0 at the bottom (the UI turns the board so your arm is at the bottom).
- The **track** is the 68 squares round the outside of the cross: in each arm, out along one side column (8), across the tip (1), back along the other side (8). Play goes anticlockwise: bottom → right → top → left.
- Each arm's **middle column** (the 7 squares inside its tip) is that player's **home column**, leading to the centre.
- **Safe squares** (marked ✕ on the cloth): 12 — in every arm the tip and the 4th square from the end of each side column. Any number of tokens, from any player, can share one; nothing is captured there.

**Seats** — 2 players sit opposite (arms 0 and 2), 3 take arms 0–2, 4 take all four. Each has **4 tokens**, which start off the board.

**Turn** — roll **two dice**, then use each die to move one token by that many squares (the same token twice is fine), in either order. A die that can't be used is lost; when neither can be used the turn passes by itself. If a die *can* be used, it must be. No extra rolls.
- **Entering**: a token comes onto the board, at the first track square of its own arm, **only on a double six**, which uses both dice (page rule). *Option "Quick start"*: any 6 enters a token, using that die.
- A token goes once round the track (67 squares), up its own home column and into the centre, which needs the **exact** count (75 steps from entry).
- **Captures**: landing on a square that isn't safe and holds another player's tokens sends them all back off the board; they need another entering roll. A player's own tokens can share a square. Nothing is captured in a home column.
- *Option "Must capture"* (the page's optional rule, off by default): a token that hasn't captured anything can't turn into its home column; it goes round the track again.

**Partners** — *option, 4 players only*: seats 1 & 3 against 2 & 4 ("like carrom"). Partners don't capture each other. Once all your tokens are home you use your rolls to move your partner's tokens. A team wins when all 8 of its tokens are home.

**End** — the first player (or team) with every token home wins and the game ends. Scores are tokens home.

**State sketch**
```ts
interface SariOptions { quickStart: boolean; mustCapture: boolean; partners: boolean }
interface Token { at: number; captured: boolean } // at: -1 off the board, 0..74 steps from entry, 75 home
interface SariState {
  seats: PlayerId[]; arms: number[]; options: SariOptions;
  tokens: Record<PlayerId, Token[]>;
  turn: number; phase: "roll" | "move" | "over";
  dice: [number, number] | null; used: [boolean, boolean];
  log: SariEvent[]; // recent rolls, moves, captures and lost dice, for the UI
}
```
- **Actions:** `roll`; `move{owner, token, die}` (a token off the board + `die` = enter).

**Required unit tests** — board geometry (68-square loop, 12 safe squares, each arm's path ends in the centre, entry squares); entering on a double six only (and on any 6 with Quick start); moving by each die, either order, same token twice; exact count to home; captures send tokens back, never on safe squares or home columns, own tokens stack; a lost die and an automatic pass; Must capture sends an uncaptured token round again; partners don't capture each other, a finished player moves their partner's tokens, the team wins together; options rejected when invalid; views are the same for everyone; no mutation.

### 8.7 Connect 5 (2, 3, 4 or 6 players; teams when 4 or 6)

A card-driven board game: play a card, cover one of its two spaces on the board, race to make lines of five. Rules from the family's description; the board layout is our own. Hidden hands, so **no spectators**.

**Sides** — 2 players = 1v1, 3 = three solo colours, 4 = 2 teams (seats 1 & 3 against 2 & 4), 6 = 3 teams of 2 (seats 1 & 4, 2 & 5, 3 & 6). `team = seat % teams`, so turns alternate between teams. Five players can't split evenly and are refused (`GameDefinition.playerCounts`).

**Deck and deal** — two 52-card decks (104). Hands: 7 cards with 2 players, 6 with 3 or 4, 5 with 6. Seat 1 starts.

**Board** — 10×10. The 4 corners are free spaces that count as everyone's chip. The other 96 show the 48 non-Jack cards twice. The layout is the family's printed board, typed in row by row as `LAYOUT` in the rules package (top row: free, 6♦ 7♦ 8♦ 9♦ 10♦ Q♦ K♦ A♦, free; bottom row: free, 9♠ down to 2♠, free). A unit test checks every card appears exactly twice.

**Turn**
- First, optionally, swap **one dead card** (both its spaces covered): discard it and draw.
- Then play a card face up and:
  - a normal card: put a chip on one of its two spaces, if open;
  - a **two-eyed Jack** (♦J, ♣J): a chip on any open space;
  - a **one-eyed Jack** (♥J, ♠J): remove an opponent's chip (never one in a finished line); no chip is placed.
- Draw back up. An empty draw pile is refilled by shuffling the discards.
- Chips never move except by a one-eyed Jack. Only when nothing can be played (all dead, swap used) may a player pass.

**Lines** — five in a row across, down or diagonally, corners counting. After each chip, the run through it in each direction is checked and 5-cell windows containing it are accepted from one end, each sharing at most one chip with the team's earlier lines (so a run of 9 is two lines). Chips in finished lines are locked.

**Winning** — 2 lines with two sides, 1 line with three. The first team to reach it wins at once. Scores are lines per player (their team's).

**State sketch**
```ts
interface C5State {
  seats: PlayerId[]; teams: 2 | 3; target: 1 | 2; handSize: number;
  hands: Record<PlayerId, Card[]>; deck: Card[]; discard: Card[];
  chips: (Team | null)[];            // 100 cells; corners stay null
  lines: { team: Team; cells: number[] }[];
  turn: number; swapped: boolean; lastPlayed: Record<PlayerId, Card | null>;
  log: C5Event[]; winner: Team | null;
}
```
- **Actions:** `swap{card}`, `play{card, cell}`, `pass`.

**Required unit tests** — board (matches the printed sheet, each card twice, corners free, no Jacks); setup for 2/3/4/6 (sides, target, hand sizes, 104 cards), 5 refused; normal play on either twin, refused when covered; two-eyed Jack anywhere open but corners; one-eyed Jack only on an opponent's chip outside a finished line; draw and reshuffle; dead-card swap once a turn; pass only when stuck; lines in all four directions, corners, a run of 9 = 2 lines, overlap of 2 refused; winning with 2 and 3 sides, partners together; views hide hands and the deck; no mutation; random games always legal and finish.

**UI** (phones, older players) — the 10×10 board looks like the printed sheet (white paper, black grid lines, rank top-left and suit bottom-right, poker-chip corners, "One-eyed Jacks remove" / "Two-eyed Jacks are wild" printed above and below); chips are poker chips chips in team colours, finished lines outlined. The fanned hand below: tap a card to light its spaces (both twins, any open space for a wild Jack, removable chips for a one-eyed Jack), then tap a lit space, or double-tap. A dead card shows a "Swap" tag. The dock shows each team with its lines out of the target and whose turn it is.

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
- **M16 — 5-3-2 rules.** `@fg/game-five-three-two` with the 8.4 test list, registered as `fivethreetwo`, `allowSpectators: false`.
  *Accept:* tests green; no UI yet.
- **M17 — 5-3-2 computer players.** Easy, Medium and Hard bots (trump choice, pulls, give-backs, card play) using only their own view; the lobby seats 1–2 bots with 3 players.
  *Accept:* bots-only simulations always move legally through pulls and many rounds; Hard beats Medium beats Easy on average.
- **M18 — 5-3-2 table UI.** As in 8.4: one phone screen during play (table, action bar, hand, dock), trump picker, trick area, pulling panel, round summary and score card.
  *Accept:* a game against 2 bots plays several rounds with pulls in a phone-sized browser.
- **M19 — 5-3-2 how to play + browser test.** A short illustrated "How to play" walkthrough and a Playwright test with 3 phones (trump choice, a played trick, spectators refused).
  *Accept:* `pnpm test:browser` passes.
- **M20 — Mendicot rules.** `@fg/game-mendicot` with the 8.5 test list, registered as `mendicot`, `allowSpectators: false`.
  *Accept:* tests green; no UI yet.
- **M21 — Mendicot computer players.** Easy, Medium and Hard bots that play with their partner (don't overtake a winning partner, feed tens to a partner who's winning, fight for a pile full of tens).
  *Accept:* bots-only simulations always move legally; Hard teams beat Medium teams beat Easy teams on average.
- **M22 — Mendicot table UI.** As in 8.5, on one phone screen during play.
  *Accept:* a game with 3 bots plays several hands in a phone-sized browser.
- **M23 — Mendicot how to play + browser test.** Walkthrough cards and a Playwright test with 4 phones (trumps, a trick, spectators refused) plus a vs-bots run.
  *Accept:* `pnpm test:browser` passes.
- **M24 — Game options + Saripat rules.**
  - `GameDefinition.optionsSchema` (optional Zod schema): the room parses the `start` message's `options` with it (`BAD_OPTIONS` when they don't fit), passes them to `setup()` and keeps them for rematches. Games without a schema still ignore options.
  - `@fg/game-saripat` with the 8.6 test list, registered as `saripat`.
  *Accept:* tests green; no UI yet.
- **M25 — Saripat computer players.** Easy (random legal move), Medium (capture > enter > reach safety or home > advance the token furthest back), Hard (scores each move by progress, captures, and the danger of ending within reach of an opponent).
  *Accept:* bots-only simulations always move legally and finish, with and without each option; Hard beats Medium beats Easy on average.
- **M26 — Saripat board UI.** The cross board drawn from the rules' geometry (turned so your arm is at the bottom), ✕ safe squares, tokens with stacking counts, two dice with the roll animation, legal moves lit: tap a token, then a die (or tap a lit square). Lobby option toggles (Quick start, Must capture, Partners) for games with options.
  *Accept:* a game against 3 bots plays to the end in a phone-sized browser.
- **M27 — Saripat how to play + browser test.** Walkthrough cards and a Playwright test (enter, capture, home).
  *Accept:* `pnpm test:browser` passes.
- **M28 — 5-3-2 Hard looks ahead.** Hard guesses the hidden cards many times (consistent with what's been seen, including suits someone has shown they're out of), plays each candidate card out to the end of the hand with Medium's rules, and picks the best on average, counting tricks against each player's target.
  *Accept:* Hard clearly beats two Mediums over many simulated matches (it only just does today: +0.8 against −0.4 a match).
- **M29 — Quicker play for players who know the games.**
  - **Quick play** (Settings): one tap plays (no Confirm), dice roll themselves, and when there's only one thing you can do (pass when nothing fits, the only card or move) it's done for you. The Undo bar still follows Undo time.
  - **Keyboard shortcuts**: ← → pick, Enter play, R roll, P pass, 1/2 die, U undo, Space send now; H shows them.
  - **Home**: game tiles come alive on hover (cards shuffle, dice roll, tokens hop); "Back to Qwixx" instead of "Back to room KQRT"; "Play now" asks Easy / Medium / Hard first.
  - **5-3-2**: the round's last trick stays 4.5 s with each player's result over the felt and "Deal round N" already in the action bar; the score card no longer pops up after each round. The hand is always ♠ ♥ ♣ ♦ with trumps marked (blue border, ★). Each trick card sits toward the player who played it, overlapping in playing order, the first marked "Led"; a cut (trump on another suit) flashes gold. Picking trumps asks "Make ♥ trumps?" first. **Rule:** a trump may only be led by the player who chose trumps, once someone has cut, or by a player with nothing but trumps. (Later: also by anyone once the player who chose trumps has played a trump.)
  - **Qwixx**: every player's score (yours first) in one Scores list under your sheet, for easy comparison.
  *Accept:* lint, typecheck, unit tests and `pnpm test:browser` pass (new `quick-play.browser.ts`).
- **M30 — Connect 5 rules.** `GameDefinition.playerCounts` (the room refuses other table sizes with `WRONG_PLAYER_COUNT`); `@fg/game-connect-five` with the 8.7 test list, registered as `connectfive`, `allowSpectators: false`.
  *Accept:* tests green; no UI yet.
- **M31 — Connect 5 computer players.** Easy: a random legal move. Medium: scores each space by the 5-windows through it, its own (to build) and every opponent's (to block); swaps a dead card first, keeps two-eyed Jacks for making or stopping a line, uses a one-eyed Jack only on a chip in an opponent's four. Hard: Medium's board sense plus its hand (windows whose empty spaces it holds cards for are worth more; a four it can finish next turn, more so two) and card counting from the face-up discards (how likely an opponent can cover a space or lift a chip, so a four they can't finish is less urgent to block). The view gains `discard` (every card played since the last reshuffle; all were seen face up).
  *Accept:* bots-only simulations always move legally and finish for 2/3/4/6 players; Hard beats Medium beats Easy on average.
- **M32 — Connect 5 board UI.** As in 8.7, on one phone screen; the lobby respects `playerCounts`; a picture panel in `games/art.tsx`.
  *Accept:* a game against 3 bots plays to the end in a phone-sized browser.
- **M33 — Connect 5 how to play + browser test.** Walkthrough cards, keyboard shortcuts, a Playwright test with 2 phones (a play, a wild Jack, a removal, spectators refused). *Done:* four rule cards (cards to chips, five in a row, the Jacks, teams and dead cards) with looping demos. The browser tests cover 2 phones taking turns with spectators refused, 5 players not being able to start, a team game against 3 computers played to a win on a phone screen with no scrolling (it uses a wild or one-eyed Jack whenever one is dealt), and the first-time rules dialog.
  *Accept:* `pnpm test:browser` passes.
- **M34 — Game-start shows + score pop-up after every round.**
  - Every multi-round game (Badam Saat, 5-3-2, Mendicot) pops the score card up at the end of each round or hand; 5-3-2 waits for the last trick to finish showing (or a tap). Reloads don't re-pop it.
  - A new game (from the lobby, Play again, or another game after one ends) opens with a ~3 s show over the screen, picked at random for the kind of game: card games get a riffle, a fan that flips face up, a shell game, a fountain, a card tornado or a collapsing house of cards; dice games a dice throw, a rattled cup or a 3-2-1 die countdown; every game can also get a rocket countdown, a slot machine or a spotlight drumroll. It ends with the game's name and a family tagline. Never on a new round, a reload or a late join. Everyone at the table sees the same show. It never blocks a tap. ⚙ Settings → Game intros turns it off; reduced motion skips it.
  *Accept:* unit tests for when a show plays and which; browser tests see the same show on two phones and none after a reload, and the score card pops up after a 5-3-2 round and a Mendicot hand.
- **M35 — Family profiles and scores.**
  - **Who's playing?** on the home page: tap your name and type your 4-digit PIN, or add yourself (your name, then a new PIN typed twice). The device stays signed in (`fg:session`). Just typing a name still plays as a guest, as before.
  - The first profile ever made is the **admin**: on the Scores page they can reset anyone's forgotten PIN (that person's devices are signed out and their next sign-in sets a new PIN).
  - `hello` carries the session; the room seats you under your profile's name, and the same profile on another phone takes back its own seat.
  - When a game ends (`playing → over`), each signed-in person seated gets a result row (won, score, table size, computers and their level) in **Cloudflare D1**. Guests, computers, restarts and abandoned games aren't recorded.
  - **Scores** page (`/scores`): wins, games played and win % per person, for each game or all games, "With family" and "Vs computers" kept apart. **Keep my scores private** leaves you off everyone else's board; you still see your own row.
  *Accept:* room tests for profile seats and game records; protocol e2e for profiles, PINs, admin reset, privacy and a real game reaching the board; component tests for the picker, home and scores page.
- **Architecture review (2026-12-10).** Guardrails landed first: `apps/server/e2e/architecture.test.ts` checks CLAUDE.md's rules from the source (pure packages, registry-only game imports, registry ↔ packages), and project skills live in `.claude/skills/` (`add-game`, `finish-milestone`, `persisted-state-change`). M36–M41 are the refactor backlog from that review, one at a time like any milestone. None changes what the family sees, except the fixes called out.
- **M36 — Room robustness.**
  - A game that throws can't brick a room: `commit()` builds every socket's `stateFor` *before* saving, and the room catches exceptions from game hooks in `act`/`botStep`/`skip`, answering with an `INTERNAL` error.
  - Dispatch moves into a pure `handle(room, by, msg, deps)` in `room.ts`. The DO's nine identical `isError ? send : commit` arms become one; `hurry`, `react` and `chat` stay in the DO.
  - Qwixx's dice wait moves into `qwixx.botPauseMs`; `freshRoll`/`AFTER_ROLL_MS` leave `game-room.ts`, so the server no longer looks at any game's state shape.
  - `skip()` reuses `act`'s validate/apply path; `@fg/protocol` takes `BOT_LEVELS` from `@fg/engine` instead of mirroring it.
  *Accept:* room tests for a throwing `apply`/`viewFor` (room unchanged, error returned) and for `handle` per message type; Qwixx bot pacing unchanged in the protocol e2e.
  *Done:* as planned. Saripat also kept `dice` at the top of its state, so the old server-side sniff paced it too; it gets the same `botPauseMs` so nothing changes for players. A throwing `viewFor` is caught by the DO (snapshots built before saving) rather than in `room.ts`.
- **M37 — Saved-state versioning.** `RoomState.v` and a `loadRoom()` that upgrades older saves on load, so `spectators`, `chat` and `botLevel` become required and the `?? []` defaults go. Optional `GameDefinition.stateVersion`: a saved game with another version goes back to the lobby (with a message) instead of meeting rules it doesn't fit.
  *Accept:* room tests load a v0 room and a game saved under an older `stateVersion`.
  *Done:* as planned. No message is shown when a game is sent back to the lobby (the room simply is in the lobby when people reconnect after the deploy); a game that no longer exists is treated the same way.
- **M38 — `@fg/cards`.** One pure package for `Suit`, `Card`, `suitOf`, `rankOf` (rank order as a parameter), deck building, `cardSchema` and hand sorting, used by Badam Saat, 5-3-2, Mendicot, Connect 5 and `apps/web/src/games/shared/cards.tsx`.
  *Accept:* no game package defines its own `suitOf` or copies card plumbing (suit list, deck building, card regex, sort); a game's `rankOf` is one line naming its rank order, and a game keeps its own `SUITS` only where its deck order depends on it; every game's tests unchanged and green.
  *Done:* each game now only names its own choices in one line each: `rankOf = rankValue(RANKS, 7)` and the like. Connect 5 keeps its own `SUITS` order (S, H, C, D), because that order decides its deck and so every seeded deal. Games re-export `Card`, `Suit`, `SUITS` and `suitOf`, so the web's imports didn't change. Before and after, every game's deck, sort, ranks and card schema were compared and found identical.
- **M39 — Web sync hygiene.**
  - The store drops a snapshot whose `seq` isn't newer than the one it holds (reset on `welcome`).
  - `net/socket.ts` ignores messages from a socket it has replaced, and no longer reports a store exception as "not JSON".
  - Reaction timers and chat are cleared on `disconnect`.
  - `storage.ts` becomes one typed table of `fg:*` keys with a codec per value (including `fg:intro-preview`), and old `fg:token:*` entries are pruned.
  *Accept:* unit tests for stale and replayed snapshots, a replaced socket, and storage round-trips and pruning.
  *Done:* `lastSeq` in the store (reset on connect and welcome); socket.ts checks `this.ws !== ws` and calls the handler outside the JSON try. Seat tokens are saved as `{token, at}`. A plain-text token from an older build still reads, and is dated on the next save instead of dropped. New tests: `net/socket.test.ts`, `store/room.test.ts` and `storage.test.ts`, using `net/fake-web-socket.ts`.
- **M40 — One UI descriptor per game.** Each game folder exports a `GameUi` (board, rules, shortcuts, options, own seats, intro kind, undo label, blurb). `apps/web/src/games/registry.ts` becomes a `Record<GameId, GameUi>`, replacing seven maps keyed by `string` and `GAME_BLURB`. Each board's keys and the shortcuts dialog come from one list.
  *Accept:* a misspelled or missing game id fails `pnpm typecheck`; component tests unchanged.
  *Done:* `games/<game>/ui.ts` per game (tic-tac-toe moved into `games/tictactoe/`); `gameUis: Record<GameId, GameUi | null>` read through `gameUi(id)`. Keys: `useGameKeys(list, handlers, enabled)` with a typed handler per entry, and `moveCursor` replacing `cursorKeys`. The room's Space/U/Esc are `UNDO_KEYS`, shared with the dialog. Some shortcut lines now list Enter on its own line. Checked both ways: removing or misspelling an entry fails typecheck.
- **M41 — Split the room screen; shared board hooks.**
  - `routes/room.tsx` (~1,200 lines) splits into `routes/room/` (`undoable-game`, `game-picker`, `players`, `header`, `game-area`).
  - New shared pieces in `games/shared/`: `usePickToPlay` (select → confirm → double-tap, 4 copies), `useTransient` (events kept on screen, 5 copies), `useScoreCard` (3 copies), `<Modal>` (9 copies), `nameOf`.
  - Fix: boards use the `quickPlay` prop rather than `useQuickPlay()`, so read-only viewers get the right hint.
  *Accept:* component and smoke tests unchanged and green; no file in `apps/web/src` over ~500 lines.
  *Done:* `routes/room/` holds seven files (the largest is 388 lines), split by a script along the old top-level declarations, so the code itself is unchanged. Shared: `namesFor`, `useTransient` (also behind Qwixx's `useCelebration`), `useScoreCard`, `useModal` and `useTapToPlay`. `useModal` is a hook rather than a `<Modal>` component, because the nine dialogs differ in everything but the open-on-mount effect. `useTapToPlay` shares only the tap decision, because each game's hints differ. Connect 5's board grid moved to `connect-five/board.tsx` and 5-3-2's action bar to `five-three-two/action-bar.tsx`. Largest file is now 480 lines (Saripat). One behaviour change: like the other games, Badam Saat no longer reopens the score card when a finished game is reloaded.
- **Later.** Expo iOS app reusing `packages/*`; Playwright multi-player e2e; GitHub Actions CI + deploy.
