# Family Games

Online multiplayer board games for family play: **Qwixx** (2–5 players) and tic-tac-toe.
Create a room, share the 4-letter code or link, and play in any phone or desktop browser —
with chat, rematches, reconnect-on-refresh, and host controls to skip someone who dropped off. See `docs/PLAN.md` for the full plan
and `docs/DECISIONS.md` for the decision log.

## Prerequisites

- Node.js 22+ (developed on 26)
- pnpm 12 (`corepack enable` or `npm i -g pnpm`)

## Setup

```bash
pnpm install
pnpm dev
```

Open http://localhost:5173. The page calls `/api/health`, which Vite proxies to the Worker
running under `wrangler dev` on http://localhost:8787. "Server: ok" means everything is wired up.

## Commands

| command          | what it does                                              |
|------------------|-----------------------------------------------------------|
| `pnpm dev`       | wrangler dev (:8787) + Vite (:5173) together, via Turborepo |
| `pnpm test`      | Vitest in every package                                   |
| `pnpm lint`      | Biome check (`pnpm format` to auto-fix)                   |
| `pnpm typecheck` | `tsc --noEmit` in every package                           |
| `pnpm build`     | build the web app to `apps/web/dist`                      |
| `pnpm preview`   | production build served by `wrangler dev` alone on :8787 (no Vite) |
| `pnpm run deploy` | build web, then `wrangler deploy` (needs `wrangler login`). Bare `pnpm deploy` is a pnpm built-in — use `run`. |

To try two players locally, open the room in a normal window and in a private/incognito window
(each browser profile is one player; refreshing keeps your seat).

`pnpm test` includes an end-to-end test (`apps/server/e2e/`) that boots the Worker locally and
plays a tic-tac-toe game over two WebSockets.

## Deploying (Cloudflare Workers Free plan)

One-time: `pnpm --filter @fg/server exec wrangler login` (opens a browser to authorize your
Cloudflare account). Then:

```bash
pnpm lint && pnpm typecheck && pnpm test
pnpm run deploy
```

Wrangler prints the public URL (`https://family-games.<your-subdomain>.workers.dev`). The web app,
API and WebSockets are all served by that one Worker. Logs: Cloudflare dashboard → Workers →
family-games → Logs.

After editing `apps/server/wrangler.jsonc`, regenerate Worker types with
`pnpm --filter @fg/server cf-typegen`.

## Layout

```
apps/server            Cloudflare Worker (Hono) — later the GameRoom Durable Object
apps/web               React + Vite + Tailwind client
packages/engine        @fg/engine     — GameDefinition interface + helpers (pure TS)
packages/protocol      @fg/protocol   — wire message types + Zod schemas
packages/games         @fg/games      — registry.ts (the only way the server sees games)
packages/games/*       @fg/game-*     — one package per game's rules
```

Workspace packages export their TypeScript source directly (`"exports": "./src/index.ts"`);
Vite and Wrangler bundle it, so there is no per-package build step.
