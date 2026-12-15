# WebSockets, Cloudflare Workers and Durable Objects, using this repo

For an experienced engineer who is new to these. Limits and prices were checked in December 2026
and change often, so confirm them in the docs linked at the end.

---

# Part 1: WebSockets

## 1.0 The model

A WebSocket is one long-lived, two-way, message-framed connection over TCP.

- It starts as an HTTP `GET` with `Upgrade: websocket`. The server answers `101 Switching Protocols`,
  and from then on the socket no longer speaks HTTP.
- Either side can send at any time. Messages arrive whole (framed) and in order (TCP).
- **You get only the pipe.** There is no request/response correlation, routing, status codes,
  retries, redelivery or reconnection. You design a protocol on top.
- Browsers send cookies on the upgrade and **CORS does not apply**, so the server must check
  `Origin` if it relies on cookies. Browsers can't set custom headers such as `Authorization`.
- Connections die silently (Wi-Fi to cellular, NAT timeouts, a suspended phone tab). Either end may
  believe a dead socket is open, so you need heartbeats.

| Technique | Direction | Use when |
|---|---|---|
| Polling | client pulls | Updates are rare and seconds of delay are fine |
| Long polling | server answers when it has data | WebSockets are blocked |
| Server-Sent Events (SSE) | server to client only | Feeds, notifications, token streaming. Plain HTTP, auto-reconnects |
| WebSocket | both ways | Chat, games, collaborative editing |
| WebTransport (HTTP/3) | both ways, multiple streams, datagrams | Latency-critical media or games |
| WebRTC | peer to peer | Audio, video |

### How this repo uses it

**Upgrade.** The Worker routes the request to the room that owns it (`apps/server/src/app.ts`):

```ts
app.get("/api/rooms/:code/ws", async (c) => {
  const code = parseRoomCode(c.req.param("code"));
  if (!code) return c.text("Room not found", 404);
  if (c.req.header("Upgrade")?.toLowerCase() !== "websocket") {
    return c.text("Expected WebSocket upgrade", 426);
  }
  return c.env.ROOM.getByName(code).fetch(c.req.raw);
});
```

**Accept** (`apps/server/src/game-room.ts`):

```ts
const { 0: client, 1: server } = new WebSocketPair(); // two ends of one pipe
this.ctx.acceptWebSocket(server);                     // we keep this end (hibernatable)
server.serializeAttachment({ playerId: null });       // per-connection "session"
return new Response(null, { status: 101, webSocket: client }); // client gets the other
```

**A protocol on top** (`packages/protocol/src/messages.ts`). A discriminated union stands in for
HTTP routes:

```ts
export const clientMessageSchema = z.discriminatedUnion("type", [
  helloSchema, startSchema, actionSchema, chatSchema,
  reactSchema, rematchSchema, skipSchema, sitSchema,
]);
```

**Untrusted input.** Size check, then JSON, then Zod, then "have you said hello?", then game rules:

```ts
if (typeof data !== "string" || data.length > MAX_MESSAGE_BYTES) { /* reject */ }
const parsed = clientMessageSchema.safeParse(json);
if (!parsed.success) return send(ws, error("BAD_MESSAGE", "Unrecognized message"));
```

**Authentication** happens in the first message, not in the upgrade. `hello` carries a secret seat
token that was issued in `welcome` and kept in `localStorage`.

**Full-state sync.** Clients send intents. The server validates, persists, then sends each player
their own view:

```ts
private async commit(room: RoomState): Promise<void> {
  await this.save(room);                          // persist first
  for (const ws of this.ctx.getWebSockets()) {
    const { playerId } = ws.deserializeAttachment() as Attachment;
    if (playerId) send(ws, stateFor(room, playerId)); // then fan out
  }
}
```

This is why reconnecting is easy: the next snapshot is the whole truth, with nothing to replay.
Diffs save bandwidth but require gap detection and resync. (`seq` is sent, but the client does not
compare it today. TCP ordering covers a single connection.)

**Heartbeat and reconnect** (`apps/web/src/net/socket.ts`):

```ts
this.pingTimer = setInterval(() => {
  if (Date.now() - this.lastHeard > SILENCE_LIMIT_MS) ws.close(); // 60s of silence = dead
  else if (ws.readyState === WebSocket.OPEN) ws.send(PING);       // every 25s
}, PING_EVERY_MS);

export function backoffDelay(attempt: number, random = Math.random): number {
  const ceiling = Math.min(30_000, 500 * 2 ** attempt);
  return ceiling / 2 + random() * (ceiling / 2); // jitter avoids a thundering herd
}
```

It also reconnects on `online` and `visibilitychange`, and **drops** intents sent while offline
rather than queueing them, because the state may have moved on.

## 1.1 Compared with Rails and Spring Boot

| Concern | Rails (Action Cable) | Spring Boot | This repo |
|---|---|---|---|
| Endpoint | `/cable` mounted in the app | `@EnableWebSocketMessageBroker` or a `WebSocketHandler` | Hono route that forwards to a DO |
| Grouping | Channel plus `stream_from "room_#{id}"` | STOMP destinations, `/topic/room.{id}` | One object per room; its sockets *are* the group |
| Dispatch | Channel methods | `@MessageMapping` | `switch (msg.type)` |
| Cross-node fan-out | Redis (or Solid Cable) pub/sub adapter | External STOMP broker relay (RabbitMQ) or Redis | Not needed: a room lives in one place |
| Session state | Connection instance variables | `WebSocketSession` attributes | `serializeAttachment` |
| Shared state | Database rows | Database or cache | The object's memory plus its private storage |
| Concurrency | Locks, `with_lock` | `synchronized`, optimistic locking | Single-threaded actor per room |

The key shift: in Rails or Spring, any node can hold any connection, so you need a **backplane**
(pub/sub) to reach players on other nodes, plus locking to protect shared game state. A Durable
Object turns that around: all connections for a room are **routed to the one process that owns the
state**. It is the actor model (Erlang processes, Akka actors, Orleans grains). Phoenix Channels is
the nearest web-framework equivalent in spirit.

## 1.2 Best practices for scaling

**Architecture choices**

1. *Stateless gateways plus a backplane* (Redis, NATS, Kafka). Standard and flexible; the backplane
   and presence tracking become the hard parts.
2. *Sharding by key* (actors, Durable Objects). Strong consistency per key; a very hot key is the limit.
3. *Managed service* (API Gateway WebSockets, AppSync Events, Ably, Pusher). You rent the
   connection layer.

**Checklist**

- Keep connection handling thin and state recoverable. Any server may die.
- Authenticate at connect or first message, and re-check authorization per action.
- Check `Origin`. Cap message size, message rate, connections per user and per room.
- Close sockets that never authenticate.
- Heartbeat on both sides, and have the server reap silent connections.
- Reconnect with exponential backoff and jitter. Plan for **reconnect storms** after a deploy.
- Handle backpressure: a slow consumer makes the send buffer grow. In browsers and Node watch
  `bufferedAmount`; drop or coalesce stale updates, or disconnect the client.
- Assume messages can be lost around a disconnect. For must-not-lose commands, add client message
  ids, server acks and idempotency.
- Version the protocol. Old tabs keep running old code against your new server.
- Drain connections on deploy, spread over time.
- Load balancers need long idle timeouts. With multiple nodes you need sticky routing only if you
  hold state in memory or support long-polling fallback.
- Don't use a WebSocket for what plain HTTP does better (CRUD, cacheable reads, uploads).

## 1.3 What would need to change to scale this code

**The design already scales in number of rooms.** Each room is an independent object, so 10,000
rooms need no architectural change. The limits are per room (soft limit of about 1,000 requests
per second per object) and in the surrounding hardening.

Gaps I see, in priority order, if this were public:

| Gap | Where | Change |
|---|---|---|
| No `Origin` check | `app.ts` ws route | Allow-list your own origins |
| No limit on room creation | `POST /api/rooms` | Cloudflare rate limiting rule or binding; Turnstile |
| 4-letter codes (about 330k) are guessable, and anyone with a code can watch | `room-code.ts` | Longer codes or an invite secret |
| Sockets that never send `hello` are unlimited | `GameRoom.fetch` | Cap `getWebSockets().length`; time out silent ones |
| Only reactions are throttled | `webSocketMessage` | Per-connection rate limit for all message types |
| A silently dead client stays "connected" until the runtime notices | DO | Sweep with an alarm using `getWebSocketAutoResponseTimestamp` |
| Disconnected spectators keep their slot (cap 8) | `room.ts` `join` | Expire or reuse stale entries |
| No protocol version | `hello` | Add `v`; tell stale clients to reload |
| No schema version on persisted `RoomState` | DO storage | Add `version` and migrate on load |

**For much bigger rooms** (say thousands of spectators on one game):

- `commit()` serializes one snapshot per socket. Serialize once when views are identical
  (`openInformation` games).
- Fan out through a tree: the game object publishes to several "spectator relay" objects, each
  holding a slice of the sockets.
- Send diffs, and coalesce rapid updates.

**For product features** (accounts, history, matchmaking, leaderboards): anything that queries
*across* rooms doesn't belong in room objects. Add D1 (SQL) for that, and Queues to write results
into it asynchronously.

**Latency:** an object lives in one location, normally near whoever first created it. A Seattle
host means Pune players cross the world on every move. That's fine for turn-based games.
`locationHint` can choose a region.

## 1.4 Monitoring and memory leaks

**What to measure**

- Open connections, connects and disconnects per second, close codes (a rise in `1006` means
  abnormal closure), connection duration, reconnect rate.
- Messages and bytes in and out, per type. Rejected messages by error code.
- Handler latency, and end-to-end latency (client sends, client sees the new state).
- Send buffer depth, memory per instance, restarts.

HTTP-style request metrics miss most of this: one upgrade request may live for hours.

**Typical WebSocket leaks**

- Map entries per connection that are never removed on close or error.
- Timers and intervals not cleared; event listeners added on each reconnect.
- Unbounded per-client queues or histories.

How to find them: plot memory against connection count. Memory that keeps climbing while
connections are flat is a leak. Reproduce with a connect/disconnect churn test (k6 or Artillery),
then compare heap snapshots (Chrome DevTools works with `wrangler dev`).

**In this repo:** chat is capped at 50, spectators at 8 and players at 8. `lastReaction` is bounded
by those and is dropped on hibernation. The client clears its timers and listeners in `close()`.
Unauthenticated sockets are the unbounded item (table above).

**On Cloudflare**

- Dashboard metrics and the GraphQL Analytics API, including Durable Object memory usage.
- Workers Logs (already on: `"observability": { "enabled": true }`) and `wrangler tail` for live logs.
- Memory limit is 128 MB, and several objects of one class can share an isolate and its memory.
- Hibernation hides leaks, because memory is thrown away whenever the object sleeps.
- Next step here: structured logs such as
  `console.log({ event: "ws_close", room: room.code, code })`, so they can be filtered. For custom
  counters, use Workers Analytics Engine. Never log seat tokens.

---

# Part 2: Cloudflare

## 2.1 The platform, mapped to AWS

| Cloudflare | Closest AWS | Main difference |
|---|---|---|
| Workers | Lambda, Lambda@Edge, CloudFront Functions | V8 isolates, not containers: near-zero cold start, runs at the edge, billed on CPU time. Not a full Node runtime |
| Durable Objects | No direct match. Roughly Lambda + DynamoDB + API Gateway WebSockets, or ECS actors | Addressable single-threaded instance with its own storage |
| Workers Static Assets, Pages | S3 + CloudFront, Amplify Hosting | Prefer Workers with assets for new projects |
| R2 | S3 | S3-compatible API, no egress fees |
| KV | DynamoDB with eventual consistency, or a global cache | Fast reads, slow to propagate writes |
| D1 | Aurora Serverless, RDS | Managed SQLite; many small databases rather than one big one |
| Hyperdrive | RDS Proxy | Pools and caches connections to your existing Postgres or MySQL |
| Queues | SQS | Push or pull consumers |
| Workflows | Step Functions | Durable steps written as code |
| Cron Triggers | EventBridge Scheduler | |
| Containers | Fargate, App Runner | Controlled from a Worker |
| Workers AI, AI Gateway, Vectorize | Bedrock, OpenSearch vector | |
| Analytics Engine | CloudWatch custom metrics, Timestream | |
| DNS | Route 53 | |
| CDN | CloudFront | |
| WAF, rate limiting, DDoS | WAF, Shield | |
| Turnstile | WAF CAPTCHA | |
| Zero Trust: Access, Tunnel, Gateway | Verified Access, Client VPN | Access puts SSO in front of any app, such as staging |
| Load Balancing | Route 53 health checks, ALB | |

The structural difference: AWS is **region-first** (pick `us-west-2`, wire up VPCs and IAM).
Cloudflare is **global-first**: code runs everywhere, there is no VPC to design, and resources are
connected to code with **bindings**.

### Workers

```ts
// apps/server/src/index.ts
export { GameRoom } from "./game-room";
export default app; // a Hono app has the required fetch(request, env, ctx) handler
```

Workers are stateless. Don't keep request data in globals: an isolate is reused unpredictably.

`apps/server/wrangler.jsonc` is the infrastructure definition:

```jsonc
"assets": { "directory": "../web/dist", "not_found_handling": "single-page-application",
            "run_worker_first": ["/api/*"] },
"durable_objects": { "bindings": [{ "name": "ROOM", "class_name": "GameRoom" }] },
"migrations": [{ "tag": "v1", "new_sqlite_classes": ["GameRoom"] }]
```

A **binding** is dependency injection plus permission in one: `env.ROOM` is a ready client, with no
endpoint, credentials or SDK setup. A **migration** declares creating, renaming or deleting a
Durable Object class. It is not a data schema migration.

### Durable Objects

**Addressing.** The same name reaches the same instance, worldwide:

```ts
if (await c.env.ROOM.getByName(code).claim(code)) { ... } // RPC: call a method on the object
```

**Concurrency.** One instance, one thread. Two players tapping at once are processed in turn, so
there are no locks. The caveat: `await` on external I/O such as `fetch` lets other events
interleave. The runtime's protection (input and output gates) applies to storage operations.

**Storage and loading:**

```ts
ctx.blockConcurrencyWhile(async () => {            // no events until state is loaded
  this.room = (await ctx.storage.get<RoomState>("room")) ?? null;
});
await this.ctx.storage.put("room", room);          // private to this object, transactional
```

SQLite-backed objects also expose `ctx.storage.sql.exec(...)` when you want tables.

**Hibernation**, the concept that surprises people. An idle object is evicted from memory while its
sockets **stay open**. The next message runs the constructor again.

- Instance fields are lost. Attachments (max 16 KiB) and storage survive.
- Use `ctx.acceptWebSocket()` and the `webSocketMessage`/`webSocketClose` methods, not
  `server.accept()` with event listeners.
- `setTimeout`, `setInterval` and pending I/O prevent hibernation.
- Pings are answered without waking the object:
  `ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG))`

**Alarms** are the timer that works with hibernation. Each save pushes cleanup 24 hours out:

```ts
await this.ctx.storage.setAlarm(Date.now() + ROOM_IDLE_MS);
// later, alarm() deletes the room if nobody is connected
```

An object has one alarm at a time, and your handler should be safe to run twice.

**Cost model.** Requests plus active duration (GB-s) plus storage. Incoming WebSocket messages are
billed at 20:1 (20 messages count as 1 request), outgoing messages are free, and hibernating
objects incur no duration charge. The free plan allows 100,000 requests a day, which is plenty for
family games.

## 2.2 Permissions model

There are two separate questions.

**What can running code touch?** Bindings. A Worker can use only the R2 buckets, databases, object
namespaces and secrets bound to it. Compare an AWS execution role plus environment variables,
collapsed into one config block. There is no per-binding "read only" policy language as in IAM. For
narrower access, put a small Worker in front of the resource and give others a **service binding**
to it.

**Who can change things?** People and tokens.

- **Account** holds Workers, storage and members. **Zone** is one domain within it, holding DNS,
  WAF and cache settings.
- Members get **roles**. For Workers the current ones are Metadata Read-Only, Content Read-Only,
  Editor and Admin.
- Scopes are platform (everything), product (all Workers) or **resource** (one Worker).
- **API tokens** carry permissions, resource scope, and optional expiry and IP restrictions. Prefer
  account-owned tokens for CI, so they don't depend on one person. Never use the Global API Key.
- `wrangler login` (OAuth) is for humans and doesn't support the granular scopes.

Compared with IAM, it is much simpler and less expressive: roles and scopes, with no JSON policies,
condition keys or role chaining.

## 2.3 Making permissions granular

1. **Humans:** SSO and mandatory 2FA. Very few Super Administrators. Most people get read-only on
   production.
2. **One token per pipeline and environment**, stored in the matching GitHub environment.
3. Scope it to **one Worker with the Editor role**. Creating a new Worker needs Admin at Workers
   product scope, so do that once by hand or with a separate, tightly held token.
4. Check which other products support per-resource scoping; several are still product-wide.
5. Set expiry, rotate, and review the audit log.
6. Runtime secrets go in `wrangler secret put` (per environment), never in `vars` or git.

**This repo today:** a token from the Workers-edit template (see `docs/DECISIONS.md`, 2026-11-28).
CI's `staging` and `production` jobs each read `CLOUDFLARE_API_TOKEN` from their own GitHub
environment, so you can tighten this without touching `ci.yml`: create two account-owned tokens,
one scoped to `family-games-staging` and one to `family-games`.

## 2.4 Accounts, environments and services

You do **not** need an account per service. A service is usually one Worker.

| Setup | Isolation | Fits |
|---|---|---|
| One account, Wrangler environments | Separate Workers and data; shared members and limits | Side projects, small teams (this repo) |
| **Account for prod, account for non-prod** | Hard boundary for permissions, limits and blast radius | A good default for companies |
| Account per team or business unit | Strongest autonomy, most administration | Large organizations |

Note that a **domain (zone) lives in exactly one account**, so a separate non-prod account usually
means a separate domain.

```jsonc
"env": { "staging": { "name": "family-games-staging", "durable_objects": { ... } } }
```

`wrangler deploy --env staging` creates a separate Worker with its own Durable Objects. Bindings,
`vars` and secrets are **not inherited**, so repeat them per environment. For a monorepo, give each
service its own directory, `wrangler.jsonc` and deploy job. Name resources consistently, for example
`<service>-<env>`.

## 2.5 Making changes: Wrangler, Terraform and CI/CD

Split by what changes together:

| Tool | Owns |
|---|---|
| **Terraform** | Long-lived account and zone setup: DNS, WAF, rate limits, Access policies, R2 buckets, D1 databases, queues, members |
| **Wrangler** | Application code, bindings, Durable Object migrations, deployments |

- Give each resource **one owner**. Terraform and Wrangler both managing a Worker's versions causes
  drift. This matters more with Durable Objects, whose migrations apply at deploy time.
- No dashboard edits in production. If you must in an incident, bring the change back into code.
- Terraform: remote encrypted state (R2 works as an S3-compatible backend), `plan` on PRs, `apply`
  after merge with approval, a separate state per environment, pinned provider version. Read the
  upgrade guide before moving to provider v5.
- Migrating existing setup: `cf-terraforming` generates config from a live account.

**What this repo already does** (`.github/workflows/ci.yml`):

```
PR      → lint, typecheck, test, build, wrangler deploy --dry-run
master  → the same → deploy staging → smoke test + Playwright → deploy production → smoke test (fail → wrangler rollback)
```

Each deploy is tagged with the commit SHA (`--message "$GITHUB_SHA"`), so `wrangler rollback` has a
known target. The production job also records the live version before it deploys, and rolls back
to it if the migrations or smoke test fail. Possible additions: a manual approval on the `production` environment, and gradual
deployments (percentage rollout) once there is real traffic.

**Deploy cautions with stateful objects**

- During a rollout, new Worker code may call an old object, or the reverse. Keep RPC and stored
  data backward compatible for one release.
- A rollback does not roll back stored data, and can't cross some Durable Object migrations.
- Deleting a class with a `deleted_classes` migration **destroys its data**.
- Deploys can disconnect WebSockets, so reconnect logic is required, not optional.

---

# Part 3: Things you might be missing

- **Workers are not Node.** `nodejs_compat` covers much of it, but check library support.
- **`compatibility_date`** pins runtime behavior. Bump it deliberately and test.
- **Limits drive design:** CPU per request (30 s default for objects), 128 MB memory, storage per
  object, and daily free-plan caps.
- **Local dev is faithful:** `wrangler dev` runs `workerd`, the production runtime. For tests, look
  at `@cloudflare/vitest-pool-workers` (it would need approval as a new dependency). It can trigger
  alarms, which `DECISIONS.md` notes are untested today.
- **Durable Objects are not a database.** You can't query across them or list rooms by content.
- **One object is not a global singleton for everything.** A single "lobby" object that every
  request touches is the classic bottleneck.
- **Data location:** jurisdiction restrictions exist if data must stay in a region.
- **Lock-in:** `packages/games` and `packages/room` (once `apps/server/src/room.ts`) are pure and portable. Only
  `game-room.ts`, `app.ts`, `ids.ts` and the config are Cloudflare-flavored. That is worth copying.
- **Cost safety:** set budget alerts. A reconnect loop bug can burn requests quickly.

## Exercises, in order

1. `pnpm dev`, open DevTools → Network → WS, and watch the frames during a game.
2. Run `wrangler tail`, add a `console.log` in the constructor, and watch it re-run after hibernation
   (try this on staging; local dev may not hibernate the same way).
3. Add an `Origin` check with a test.
4. Add a protocol version to `hello`.
5. Create a Worker-scoped token for staging and swap it into the GitHub environment.
6. Store finished-game results in D1.

## Resources

**WebSockets**
- [MDN WebSockets API](https://developer.mozilla.org/en-US/docs/Web/API/WebSockets_API)
- [RFC 6455](https://datatracker.ietf.org/doc/html/rfc6455)
- [OWASP WebSocket Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html)
- [AWS: exponential backoff and jitter](https://aws.amazon.com/blogs/architecture/exponential-backoff-and-jitter/)

**Cloudflare**
- [Durable Objects docs](https://developers.cloudflare.com/durable-objects/)
- [WebSockets best practices](https://developers.cloudflare.com/durable-objects/best-practices/websockets/)
- [Limits](https://developers.cloudflare.com/durable-objects/platform/limits/) and
  [pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)
- [Metrics and analytics](https://developers.cloudflare.com/durable-objects/observability/metrics-and-analytics/)
- [Workers roles and permissions](https://developers.cloudflare.com/workers/authorization/)
- [Wrangler environments](https://developers.cloudflare.com/workers/wrangler/environments/)
- [Terraform provider](https://registry.terraform.io/providers/cloudflare/cloudflare/latest/docs)

**Background**
- *Designing Data-Intensive Applications* (Kleppmann): consistency, partitioning, why single-writer
  helps.
