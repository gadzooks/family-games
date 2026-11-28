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
