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
