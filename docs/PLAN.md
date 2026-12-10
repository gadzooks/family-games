# PLAN.md — Family Board Games

## 1. Goals

- Play board and card games online with family (Pune, India and Seattle, USA), in a phone or desktop browser: tic-tac-toe, Qwixx, Badam Saat, 5-3-2, Mendicot, Saripat and Connect 5.
- Learn: WebSockets, Cloudflare Workers + Durable Objects, and later iOS via Expo.
- Stay on free tiers (Cloudflare Workers Free plan).
- A small, reusable **game framework**, so a new game is a rules package + a UI folder.

How the code fits together is in [`ARCHITECTURE.md`](ARCHITECTURE.md), the reasons behind each choice in [`DECISIONS.md`](DECISIONS.md), and the test strategy in [`TESTING.md`](TESTING.md). The original design notes (wire protocol, engine interface, repo layout) were dropped from this file on 2026-12-10, since the code and ARCHITECTURE.md are now the reference; they're in git history.

## 2. Games

The rules each game package implements, with its required tests. Code comments point here (`PLAN.md §2.x`).

### 2.1 Tic-tac-toe (architecture smoke test)

- 2 players. State: `board: (PlayerId | null)[9]`, `turn: PlayerId`, `winner`, `draw`.
- Action: `{ type: "place", cell: 0..8 }`.
- Tests: legal move, occupied cell, wrong turn, win rows/cols/diagonals, draw.

### 2.2 Qwixx (2–5 players)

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

### 2.3 Badam Saat (3–4 players)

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

### 2.4 5-3-2 (exactly 3 players, trick-taking with targets)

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

### 2.5 Mendicot / Dehla Pakad (4 players in 2 teams)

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

### 2.6 Saripat / Chausar (2–4 players, race game on a cross-shaped board)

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

### 2.7 Connect 5 (2, 3, 4 or 6 players; teams when 4 or 6)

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

## 3. Milestones

Work one milestone at a time. Each ends with `pnpm lint && pnpm typecheck && pnpm test` passing and a short summary; stop after each one for review (the `finish-milestone` skill).

An **open** milestone has a full description and an *Accept:* line. When it's done, shrink it to one line in the list below, adding anything that turned out differently; the details go in `DECISIONS.md` and the commit.

### Done

- **M0 — Scaffold.** pnpm workspace, Turborepo, Biome, `pnpm dev` (wrangler dev + Vite), `/api/health`.
- **M1 — Engine + tic-tac-toe rules.** `@fg/engine`, `@fg/game-tictactoe`, the registry.
- **M2 — Protocol + GameRoom DO.** Zod schemas, rooms, WebSocket hello/welcome, lobby, actions, persistence, reconnect by token.
- **M3 — Web client.** Home and Room screens, reconnecting socket, Zustand store, tic-tac-toe UI.
- **M4 — Deploy.** One Worker serves the web app, `/api/*` and WebSockets.
- **M5 — Qwixx rules.**
- **M6 — Qwixx UI.**
- **M7 — Polish.** Chat, rematch, your-turn cue, connection banner, 24 h idle cleanup.
- **M8 — Computer players** (Qwixx). `GameDefinition.bot`, moved from the DO alarm; one level per room.
- **M9 — Badam Saat rules.** `shuffle`, `allowSpectators: false`.
- **M10 — Badam Saat UI** with How to play.
- **M11 — Badam Saat computer players.**
- **M12 — Badam Saat double-tap.**
- **M13 — Badam Saat big-card table.**
- **M14 — Badam Saat open-ended scoring and score card.**
- **M15 — Badam Saat one-screen phone layout** (390×664).
- **M16–M19 — 5-3-2:** rules, computer players, table UI, How to play + browser test.
- **M20–M23 — Mendicot:** rules, computer players, table UI, How to play + browser test.
- **M24–M27 — Saripat:** game options (`optionsSchema`) + rules, computer players, board UI, How to play + browser test.
- **M28 — 5-3-2 Hard looks ahead** (samples hidden hands and plays them out).
- **M29 — Quicker play.** Quick play setting, keyboard shortcuts, livelier home page, 5-3-2 trick display.
- **M30–M33 — Connect 5:** rules (`playerCounts`), computer players, board UI, How to play + browser test.
- **M34 — Game-start shows + score pop-up after every round.**
- **M35 — Family profiles and scores** (D1: profiles, PINs, results, Scores page).
- **Architecture review (2026-12-10):** `architecture.test.ts` guardrails and project skills, then M36–M41.
- **M36 — Room robustness.** `guarded()` game calls, pure `handle()`, `botPauseMs` for dice.
- **M37 — Saved-state versioning.** `RoomState.v`, `loadRoom()`, `GameDefinition.stateVersion`. No message is shown when a game goes back to the lobby.
- **M38 — `@fg/cards`.**
- **M39 — Web sync hygiene.** Stale snapshots dropped, replaced sockets ignored, typed `storage.ts`, dated seat tokens.
- **M40 — One UI descriptor per game** (`GameUi`, `GameKeys`).
- **M41 — Split the room screen; shared board hooks.** `useModal` is a hook, not a `<Modal>` component; Badam Saat no longer reopens the score card on reload.

### Later

- Expo iOS app reusing `packages/*`.
