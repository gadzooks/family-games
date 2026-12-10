// Shared harness for the server e2e tests: boots the real Worker + GameRoom Durable Object
// locally (the same workerd runtime as `wrangler dev`) and talks to it over WebSockets,
// exactly as a phone does — just without a browser. See docs/TESTING.md.
import { mkdirSync } from "node:fs";
import type { CreateRoomResponse, ServerMessage, StateMessage } from "@fg/protocol";
import { expect } from "vitest";
import { unstable_startWorker } from "wrangler";

export interface TestWorker {
  base: URL;
  dispose(): Promise<void>;
}

/**
 * Start the Worker on a free port with in-memory storage. `vars` become Worker env vars
 * (plain strings), e.g. `{ BOT_PACE: "0" }` so fast computers move at once.
 */
export async function startWorker(vars: Record<string, string> = {}): Promise<TestWorker> {
  mkdirSync(new URL("../../web/dist", import.meta.url), { recursive: true }); // assets dir must exist
  const worker = await unstable_startWorker({
    config: new URL("../wrangler.jsonc", import.meta.url).pathname,
    bindings: Object.fromEntries(
      Object.entries(vars).map(([k, value]) => [k, { type: "plain_text" as const, value }]),
    ),
    dev: { server: { port: 0 }, inspector: false, persist: false },
  });
  await worker.ready;
  return { base: await worker.url, dispose: () => worker.dispose() };
}

export async function createRoom(base: URL): Promise<string> {
  const res = await fetch(new URL("/api/rooms", base), { method: "POST" });
  expect(res.status).toBe(201);
  return ((await res.json()) as CreateRoomResponse).code;
}

type Welcome = Extract<ServerMessage, { type: "welcome" }>;

/** Minimal test client: records every message and lets tests await a matching one. */
export class Client {
  private inbox: ServerMessage[] = [];
  private cursor = 0;
  private wake: (() => void) | null = null;
  private constructor(readonly ws: WebSocket) {
    ws.addEventListener("message", (e) => {
      if (e.data === "pong") return;
      this.inbox.push(JSON.parse(String(e.data)) as ServerMessage);
      this.wake?.();
    });
  }

  static async connect(base: URL, code: string): Promise<Client> {
    const url = new URL(`/api/rooms/${code}/ws`, base);
    url.protocol = "ws:";
    const ws = new WebSocket(url);
    await new Promise((resolve, reject) => {
      ws.addEventListener("open", resolve, { once: true });
      ws.addEventListener("error", reject, { once: true });
    });
    return new Client(ws);
  }

  /** Connect and say hello; resolves with the welcome (seat id, token, role). */
  static async join(
    base: URL,
    code: string,
    name: string,
    extra: { token?: string; spectate?: boolean; session?: string } = {},
  ): Promise<{ client: Client; welcome: Welcome }> {
    const client = await Client.connect(base, code);
    client.send({ type: "hello", name, ...extra });
    return { client, welcome: await client.welcome() };
  }

  send(msg: unknown): void {
    this.ws.send(typeof msg === "string" ? msg : JSON.stringify(msg));
  }

  /** Next message (after previously consumed ones) matching `pred`; skips others. */
  async next<T extends ServerMessage>(pred: (m: ServerMessage) => m is T, ms?: number): Promise<T>;
  async next(pred: (m: ServerMessage) => boolean, ms?: number): Promise<ServerMessage>;
  async next(pred: (m: ServerMessage) => boolean, ms = 5000): Promise<ServerMessage> {
    const deadline = Date.now() + ms;
    for (;;) {
      while (this.cursor < this.inbox.length) {
        const m = this.inbox[this.cursor++] as ServerMessage;
        if (pred(m)) return m;
      }
      const left = deadline - Date.now();
      if (left <= 0)
        throw new Error(`Timed out; last messages: ${JSON.stringify(this.inbox.slice(-3))}`);
      await new Promise<void>((r) => {
        this.wake = r;
        setTimeout(r, left);
      });
    }
  }

  /** The newest state received so far (without consuming anything). */
  latest(): StateMessage | undefined {
    for (let i = this.inbox.length - 1; i >= 0; i--) {
      const m = this.inbox[i] as ServerMessage;
      if (m.type === "state") return m;
    }
    return undefined;
  }

  welcome() {
    return this.next((m): m is Welcome => m.type === "welcome");
  }
  error(code: string) {
    return this.next((m) => m.type === "error" && m.code === code);
  }
  state(pred: (s: StateMessage) => boolean = () => true, ms?: number) {
    return this.next((m): m is StateMessage => m.type === "state" && pred(m), ms);
  }

  close(): Promise<void> {
    return new Promise((r) => {
      this.ws.addEventListener("close", () => r(), { once: true });
      this.ws.close();
    });
  }
}

/**
 * Moves a player might try, read off their own view only: dice and pass buttons, trump
 * suits, each card in hand, each of their tokens with each die. Most are illegal at any given moment;
 * the server's validate() decides, as it does for a phone. Covers every game except
 * Connect 5 (whose moves need a board space), which plays in full in room.test.ts.
 */
export function candidateMoves(view: unknown, me: string): unknown[] {
  const v = view as { hand?: unknown; cards?: unknown; cardsDown?: number };
  const hand = [v.hand, v.cards].find(Array.isArray) as string[] | undefined;
  return [
    { type: "roll" },
    { type: "passWhite" },
    { type: "passColor" },
    ...["S", "H", "D", "C"].map((suit) => ({ type: "trump", suit })),
    ...Array.from({ length: v.cardsDown ?? 0 }, (_, index) => ({ type: "take", index })),
    ...(hand ?? []).flatMap((card) => [
      { type: "play", card },
      { type: "give", card },
    ]),
    // Saripat: each token with each die (the move names the die it uses).
    ...[0, 1, 2, 3].flatMap((token) =>
      [0, 1].map((die) => ({ type: "move", owner: me, token, die })),
    ),
    { type: "pass" },
  ];
}

/**
 * If it's `me`'s turn, try candidate moves until the server accepts one (the room's seq
 * moves on). Returns false when it isn't their turn or nothing was accepted.
 */
export async function playOneMove(client: Client, me: string): Promise<boolean> {
  const s = client.latest();
  if (!s?.view || !s.activePlayers?.includes(me)) return false;
  for (const action of candidateMoves(s.view, me)) {
    client.send({ type: "action", action });
    const reply = await client.next(
      (m) => m.type === "error" || (m.type === "state" && m.seq > s.seq),
    );
    if (reply.type === "state") return true;
  }
  return false;
}
