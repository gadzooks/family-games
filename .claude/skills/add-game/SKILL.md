---
name: add-game
description: Add (or port) a new game to this repo — rules package, bots, board UI, how-to-play and tests — following the repo's milestone split. Use when the user asks to add, implement or port a game, or to start the rules/bots/UI milestone of a new game.
---

# Adding a game

The source of truth is the docs. Read these first and follow them; this skill only adds
the order of work and where to copy from.

- `docs/ARCHITECTURE.md` → "Adding a game (checklist)"
- `docs/TESTING.md` → "Adding a game: test checklist" and "Writing component tests"
- `docs/PLAN.md` §8 (the game's spec, if it exists) and §9 (milestones)

If the game has no §8 entry yet, write one (rules, rule choices, the test list) and its
milestones **first**, and stop for review before writing code.

## Pick a template

Copy structure from the closest existing game, not from scratch:

| New game is like… | Copy from |
|---|---|
| Tiny, one-file rules and board | `tictactoe` (`packages/games/tictactoe`, `apps/web/src/games/tictactoe/`) |
| Dice, several players acting at once | `qwixx` |
| Trick-taking cards, hidden hands, teams | `mendicot`, `five-three-two` |
| Shedding cards, hidden hands | `badam-saat` |
| Cards + board, teams, only some table sizes (`playerCounts`) | `connect-five` |
| House rules (`optionsSchema`) | `saripat` |

**Reuse, don't copy.** If a step would copy more than a few lines from another game,
extract them first (CLAUDE.md, "Design rules"), in its own commit. Card games: build on `@fg/cards` (`packages/cards`) for suits, card ids, decks, card
schemas and sorting, passing your own ranks and orders, and reuse the shared web pieces in
`apps/web/src/games/shared/`.

## Milestones (stop after each one)

The repo builds a game in four milestones (see M30–M33 in `docs/PLAN.md`). Do one, run the
`finish-milestone` skill, and wait for review.

1. **Rules.** `packages/games/<dir>/` as `@fg/game-<dir>`: `package.json`, `tsconfig.json`,
   `src/index.ts`, `src/<dir>.ts` (one named `GameDefinition` export), `src/<dir>.test.ts`.
   Register in `packages/games/registry.ts`, `packages/games/package.json` and
   `packages/games/registry.test.ts`. Run `pnpm install` for the new workspace package.
   Add `<id>: null` to `gameUis` in `apps/web/src/games/registry.ts` (the web type check
   insists on every game; `null` keeps it hidden until its screen lands).
   With that, `apps/server/src/room.test.ts` plays it to the end automatically.
   Add a row to `CASES` in `apps/server/e2e/games.e2e.test.ts` (and moves to
   `candidateMoves` in `apps/server/e2e/client.ts` if needed).
2. **Bots.** `src/bot.ts` + `src/bot.test.ts` (legal moves only, many seeds to the end,
   Easy < Medium < Hard). Add `bot` and, if useful, `botPauseMs` / `restartRound` to the
   definition.
3. **Board UI.** Add the dependency to `apps/web/package.json`; the board in
   `apps/web/src/games/<dir>/index.tsx` with `index.test.tsx` (rendered from real
   `viewFor()` states via `apps/web/src/test/render-game.tsx`); register in
   `apps/web/src/games/<game>/ui.ts`: the game's `GameUi` (board, blurb, intro kind, and
   as needed shortcuts, house rules, `ownSeats`, `undoLabel`), added to `gameUis` in
   `apps/web/src/games/registry.ts` in place of its `null`. The board declares its keys
   once as a `GameKeys` list passed to `useGameKeys` and to `shortcuts`. Picture panel and
   `GAME_BG` in `apps/web/src/games/art.tsx`.
4. **How to play + smoke test.** `how-to-play.tsx` set as `rules` in the game's `ui.ts`; one test in
   `apps/web/e2e/smoke.browser.ts` (start, one real move — nothing more; see TESTING.md).

## Rules that bite

- Game code is pure: no `Math.random`, `Date.now`, `new Date`, Cloudflare, React or Node.
  `apps/server/e2e/architecture.test.ts` enforces this and the registry wiring.
- `viewFor` must hide secrets and cope with a player id that isn't seated (a spectator).
  Set `allowSpectators: false` if a watcher could relay hidden hands.
- Record rule choices in `docs/DECISIONS.md` as you make them.
