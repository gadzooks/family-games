# Family Games

Online multiplayer board and card games for family play: Qwixx, Badam Saat, 5-3-2, Mendicot,
Saripat, Connect 5 and tic-tac-toe, with computer players for when the family isn't around.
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
| `pnpm lint`      | Biome check (`pnpm format` to auto-fix), then jscpd for copied code and knip for unused exports, files and dependencies |
| `pnpm typecheck` | `tsc --noEmit` in every package                           |
| `pnpm build`     | build the web app to `apps/web/dist`                      |
| `pnpm preview`   | production build served by `wrangler dev` alone on :8787 (no Vite) |
| `pnpm run deploy` | build web, then `wrangler deploy` (needs `wrangler login`). Bare `pnpm deploy` is a pnpm built-in — use `run`. |

To try two players locally, open the room in a normal window and in a private/incognito window
(each browser profile is one player; refreshing keeps your seat).

`pnpm test` includes an end-to-end test (`apps/server/e2e/`) that boots the Worker locally and
plays a tic-tac-toe game over two WebSockets.

## Deploying (Cloudflare Workers Free plan)

**Automatic:** GitHub Actions (`.github/workflows/ci.yml`) runs lint, typecheck, tests and build on
every PR and push.

**PRs merge themselves.** A PR also runs the browser tests (against local dev servers), and once
everything passes, the `automerge` job merges it, deletes its branch and starts the deploy. A draft
PR waits, so open one as a draft to hold it; PRs from forks never merge themselves. (Built-in
auto-merge needs GitHub Pro on a private repo, hence the job.) The repo's "Automatically delete
head branches" setting is on too, for PRs merged by hand. To pause auto-merge, delete the
`automerge` job from `ci.yml`.

**Dependabot:** weekly, with a 7-day cooldown. npm patch and minor updates merge and deploy by
themselves like any PR. Majors, `0.x` minor bumps and GitHub Actions updates wait for you to merge
them, unless they fix a high or critical security advisory.

Every push to `master` that passes then goes:

1. **staging**: deployed to a separate Worker, `family-games-staging` (own rooms, never touches
   real games), smoke-tested, then the Playwright multi-device browser tests run against it.
2. **production**: deployed only if staging passed, then smoke-tested against `/api/health`.

Staging: https://family-games-staging.karwande.workers.dev

One-time setup for CI deploys:

1. Cloudflare dashboard → My Profile → API Tokens → Create token → **Edit Cloudflare Workers**
   template, limited to your account. Copy the token and your Account ID (Workers & Pages sidebar).
   Make sure a `workers.dev` subdomain is registered (Workers & Pages prompts on first visit).
2. GitHub repo → Settings → Environments → New environment `production`, then add:
   - secret `CLOUDFLARE_API_TOKEN`
   - variables `CLOUDFLARE_ACCOUNT_ID` and `PRODUCTION_URL` (`https://family-games.<subdomain>.workers.dev`)

   Or from the terminal:
   ```bash
   gh secret set CLOUDFLARE_API_TOKEN --env production
   gh variable set CLOUDFLARE_ACCOUNT_ID --env production --body <account-id>
   gh variable set PRODUCTION_URL --env production --body https://family-games.<subdomain>.workers.dev
   ```

The `staging` GitHub environment needs the same secret and account-ID variable, plus `STAGING_URL`:
```bash
gh secret set CLOUDFLARE_API_TOKEN --env staging
gh variable set CLOUDFLARE_ACCOUNT_ID --env staging --body <account-id>
gh variable set STAGING_URL --env staging --body https://family-games-staging.<subdomain>.workers.dev
```

**Browser tests:** `pnpm test:browser` runs locally (starts or reuses the dev servers). To test a
deployment: `BASE_URL=https://family-games-staging.<subdomain>.workers.dev pnpm test:browser`.
Manual staging deploy: `pnpm deploy:staging`.

**Rollback:** CI rolls production back by itself if the migrations or smoke test fail after a deploy.
To roll back by hand, each deploy is labelled with its commit SHA.
```bash
pnpm --filter @fg/server exec wrangler deployments list   # find a good version
pnpm --filter @fg/server exec wrangler rollback <version-id>
```
(or Cloudflare dashboard → Workers → family-games → Deployments). Then fix forward on `master`.

**Manual deploy** (from a laptop): `pnpm --filter @fg/server exec wrangler login` once, then

```bash
pnpm lint && pnpm typecheck && pnpm test
pnpm run deploy
```

The web app, API and WebSockets are all served by one Worker. Logs: Cloudflare dashboard →
Workers → family-games → Logs.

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
