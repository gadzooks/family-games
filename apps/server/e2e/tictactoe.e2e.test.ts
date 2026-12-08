// End-to-end: boots the real Worker + GameRoom DO locally (same runtime as `wrangler dev`)
// and plays a full tic-tac-toe game with two WebSocket clients.
import { mkdirSync } from "node:fs";
import type { CreateRoomResponse, ServerMessage, StateMessage } from "@fg/protocol";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { unstable_startWorker } from "wrangler";

type Worker = Awaited<ReturnType<typeof unstable_startWorker>>;
let worker: Worker;
let base: URL;

beforeAll(async () => {
  mkdirSync(new URL("../../web/dist", import.meta.url), { recursive: true }); // assets dir must exist
  worker = await unstable_startWorker({
    config: new URL("../wrangler.jsonc", import.meta.url).pathname,
    dev: { server: { port: 0 }, inspector: false, persist: false },
  });
  await worker.ready;
  base = await worker.url;
}, 60_000);

afterAll(async () => {
  await worker?.dispose();
});

/** Minimal test client: records every message and lets tests await a matching one. */
class Client {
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

  static async connect(code: string): Promise<Client> {
    const url = new URL(`/api/rooms/${code}/ws`, base);
    url.protocol = "ws:";
    const ws = new WebSocket(url);
    await new Promise((resolve, reject) => {
      ws.addEventListener("open", resolve, { once: true });
      ws.addEventListener("error", reject, { once: true });
    });
    return new Client(ws);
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

  welcome() {
    return this.next((m): m is Extract<ServerMessage, { type: "welcome" }> => m.type === "welcome");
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

type Board = { board: (string | null)[] };

async function createRoom(): Promise<string> {
  const res = await fetch(new URL("/api/rooms", base), { method: "POST" });
  expect(res.status).toBe(201);
  return ((await res.json()) as CreateRoomResponse).code;
}

describe("GameRoom over WebSockets", () => {
  it("rejects WebSockets to rooms that were never created", async () => {
    // Node's fetch() refuses to send an Upgrade header, so use a real WebSocket:
    // the server answers 404 instead of 101, which surfaces as an error before "open".
    await expect(Client.connect("ZZZZ")).rejects.toBeDefined();
  });

  it("reports whether a room exists", async () => {
    const code = await createRoom();
    expect((await fetch(new URL(`/api/rooms/${code}`, base))).status).toBe(200);
    expect((await fetch(new URL("/api/rooms/ZZZZ", base))).status).toBe(404);
  });

  it("answers ping with pong", async () => {
    const c = await Client.connect(await createRoom());
    const pong = new Promise((r) =>
      c.ws.addEventListener("message", (e) => r(e.data), { once: true }),
    );
    c.send("ping");
    expect(await pong).toBe("pong");
    await c.close();
  });

  it("plays a full tic-tac-toe game and reclaims a seat after reconnect", async () => {
    const code = await createRoom();
    expect(code).toMatch(/^[A-HJ-NP-Z]{4}$/);

    // --- Join ---
    const asha = await Client.connect(code);
    asha.send({ type: "action", action: {} });
    await asha.error("NOT_JOINED");
    asha.send({ type: "hello", name: "Asha" });
    const aWelcome = await asha.welcome();
    expect(aWelcome.roomCode).toBe(code);

    const ravi = await Client.connect(code.toLowerCase()); // codes are case-insensitive
    ravi.send({ type: "hello", name: "Ravi" });
    const rWelcome = await ravi.welcome();
    const A = aWelcome.playerId;
    const R = rWelcome.playerId;

    const lobby = await asha.state((s) => s.room.players.length === 2);
    expect(lobby.room).toMatchObject({ hostId: A, status: "lobby" });
    expect(JSON.stringify(lobby)).not.toContain(rWelcome.token);

    // --- Junk and permissions ---
    ravi.send("not json");
    await ravi.error("BAD_MESSAGE");
    ravi.send({ type: "start", gameId: "tictactoe" });
    await ravi.error("NOT_HOST");

    // --- Start ---
    asha.send({ type: "start", gameId: "tictactoe" });
    const started = await ravi.state((s) => s.room.status === "playing");
    expect(started.gameId).toBe("tictactoe");
    expect(started.activePlayers).toEqual([A]);

    // --- Play: Asha takes the top row; Ravi tries to move out of turn once ---
    let lastSeq = started.seq;
    const move = async (who: Client, cell: number) => {
      who.send({ type: "action", action: { type: "place", cell } });
      const s = await who.state((m) => m.seq > lastSeq);
      expect(s.seq).toBe(lastSeq + 1); // seq is strictly increasing by one per change
      lastSeq = s.seq;
      return s;
    };
    await move(asha, 0);
    ravi.send({ type: "action", action: { type: "place", cell: 0 } });
    await ravi.error("ILLEGAL_ACTION");
    await move(ravi, 3);
    await move(asha, 1);

    // --- Ravi drops and reconnects with his token mid-game ---
    await ravi.close();
    await asha.state((s) => s.room.players.find((p) => p.id === R)?.connected === false);
    const ravi2 = await Client.connect(code);
    ravi2.send({ type: "hello", name: "Ravi", token: rWelcome.token });
    expect((await ravi2.welcome()).playerId).toBe(R);
    const resumed = await ravi2.state();
    expect(resumed.room.players.find((p) => p.id === R)?.connected).toBe(true);
    expect((resumed.view as Board).board.slice(0, 4)).toEqual([A, A, null, R]);
    lastSeq = resumed.seq;

    await move(ravi2, 4);
    const final = await move(asha, 2);

    // --- Both see the result ---
    expect(final.room.status).toBe("over");
    expect(final.result).toEqual({ over: true, winners: [A] });
    const ravisView = await ravi2.state((s) => s.seq === final.seq);
    expect(ravisView.result).toEqual({ over: true, winners: [A] });

    // --- Chat: live broadcast, and history for someone reconnecting ---
    asha.send({ type: "chat", text: "  good game!  " });
    const live = await ravi2.next((m) => m.type === "chat");
    expect(live).toMatchObject({ from: A, text: "good game!" });
    await ravi2.close();
    const ravi3 = await Client.connect(code);
    ravi3.send({ type: "hello", name: "Ravi", token: rWelcome.token });
    await ravi3.welcome();
    expect(await ravi3.next((m) => m.type === "chat")).toMatchObject({ text: "good game!" });

    // --- Rematch: same game, Ravi goes first this time ---
    ravi3.send({ type: "rematch" });
    await ravi3.error("NOT_HOST");
    asha.send({ type: "rematch" });
    const again = await ravi3.state((s) => s.room.status === "playing");
    expect(again.activePlayers).toEqual([R]);
    expect(again.gamePlayers).toEqual([R, A]);

    await Promise.all([asha.close(), ravi3.close()]);
  }, 30_000);

  it("seats a mid-game joiner as a spectator who watches, chats and can sit afterwards", async () => {
    const code = await createRoom();
    const asha = await Client.connect(code);
    asha.send({ type: "hello", name: "Asha" });
    const A = (await asha.welcome()).playerId;
    const ravi = await Client.connect(code);
    ravi.send({ type: "hello", name: "Ravi" });
    const R = (await ravi.welcome()).playerId;
    await asha.state((s) => s.room.players.length === 2);
    asha.send({ type: "start", gameId: "tictactoe" });
    await asha.state((s) => s.room.status === "playing");

    const kiran = await Client.connect(code);
    kiran.send({ type: "hello", name: "Kiran" });
    const kWelcome = await kiran.welcome();
    expect(kWelcome.role).toBe("spectator");
    const K = kWelcome.playerId;
    const seen = await kiran.state();
    expect(seen.room.spectators.map((p) => p.id)).toEqual([K]);
    expect(seen.room.players.map((p) => p.id)).toEqual([A, R]);

    // Watches moves, can't make them, can chat.
    kiran.send({ type: "action", action: { type: "place", cell: 0 } });
    await kiran.error("ILLEGAL_ACTION");
    kiran.send({ type: "sit" });
    await kiran.error("GAME_IN_PROGRESS");
    for (const [who, cell] of [
      [asha, 0],
      [ravi, 3],
      [asha, 1],
      [ravi, 4],
      [asha, 2],
    ] as const) {
      who.send({ type: "action", action: { type: "place", cell } });
      await kiran.state((s) => (s.view as Board).board[cell] !== null);
    }
    kiran.send({ type: "chat", text: "nice!" });
    expect(await asha.next((m) => m.type === "chat")).toMatchObject({ from: K, text: "nice!" });

    // Refresh keeps the spectator role; after the game they can take a seat.
    await kiran.close();
    const kiran2 = await Client.connect(code);
    kiran2.send({ type: "hello", name: "Kiran", token: kWelcome.token });
    expect(await kiran2.welcome()).toMatchObject({ playerId: K, role: "spectator" });
    kiran2.send({ type: "sit" });
    const sat = await kiran2.state((s) => s.room.players.some((p) => p.id === K));
    expect(sat.room.spectators).toEqual([]);

    await Promise.all([asha.close(), ravi.close(), kiran2.close()]);
  }, 30_000);
});

describe("reactions", () => {
  it("broadcasts an allowed emoji to everyone and rejects anything else", async () => {
    const res = await fetch(new URL("/api/rooms", base), { method: "POST" });
    const { code } = (await res.json()) as CreateRoomResponse;
    const asha = await Client.connect(code);
    asha.send({ type: "hello", name: "Asha" });
    const { playerId } = await asha.welcome();
    const ravi = await Client.connect(code);
    ravi.send({ type: "hello", name: "Ravi" });
    await ravi.welcome();

    asha.send({ type: "react", emoji: "🎉" });
    expect(await ravi.next((m) => m.type === "reaction")).toEqual({
      type: "reaction",
      from: playerId,
      emoji: "🎉",
    });
    asha.send({ type: "react", emoji: "<b>" });
    await asha.error("BAD_MESSAGE");
    await Promise.all([asha.close(), ravi.close()]);
  });
});

describe("computer players", () => {
  it("a bot added by the host plays its Qwixx moves on its own (via the DO alarm)", async () => {
    const asha = await Client.connect(await createRoom());
    asha.send({ type: "hello", name: "Asha" });
    const A = (await asha.welcome()).playerId;
    await asha.state();

    asha.send({ type: "addBot" });
    asha.send({ type: "setBotLevel", level: "hard" });
    const lobby = await asha.state((s) => s.room.botLevel === "hard");
    const bot = lobby.room.players.find((p) => p.bot);
    expect(bot).toMatchObject({ connected: true, bot: true });
    const B = bot?.id as string;

    asha.send({ type: "start", gameId: "tictactoe" });
    await asha.error("BOTS_UNSUPPORTED");
    asha.send({ type: "start", gameId: "qwixx" });
    await asha.state((s) => s.room.status === "playing");

    // Asha rolls and passes; the bot answers the white dice by itself, after a pause
    // for the dice animation, without any message from us.
    asha.send({ type: "action", action: { type: "roll" } });
    asha.send({ type: "action", action: { type: "passWhite" } });
    type Q = { whiteSubmitted: string[]; phase: string };
    const after = await asha.state((s) => (s.view as Q).whiteSubmitted.includes(B), 20_000);
    expect((after.view as Q).phase).toBe("color");
    expect(after.activePlayers).toEqual([A]);

    await asha.close();
  }, 30_000);

  /** Asha alone with one bot in Qwixx, after she rolled and passed the white dice. */
  async function soloWaitingOnBot() {
    const asha = await Client.connect(await createRoom());
    asha.send({ type: "hello", name: "Asha" });
    const A = (await asha.welcome()).playerId;
    await asha.state();
    asha.send({ type: "addBot" });
    const lobby = await asha.state((s) => s.room.players.some((p) => p.bot));
    const B = lobby.room.players.find((p) => p.bot)?.id as string;
    return { asha, A, B };
  }
  type Q = { whiteSubmitted: string[] };

  it("Space (hurry) makes the bot move at once when playing alone", async () => {
    const { asha, A, B } = await soloWaitingOnBot();
    asha.send({ type: "start", gameId: "qwixx" });
    await asha.state((s) => s.room.status === "playing");
    asha.send({ type: "action", action: { type: "roll" } });
    asha.send({ type: "action", action: { type: "passWhite" } });
    await asha.state((s) => (s.view as Q).whiteSubmitted.includes(A));
    // Normally the bot waits ~1–2 s to "think" plus ~4 s for the dice animation.
    const t0 = Date.now();
    asha.send({ type: "hurry" });
    await asha.state((s) => (s.view as Q).whiteSubmitted.includes(B), 10_000);
    expect(Date.now() - t0).toBeLessThan(2500);
    await asha.close();
  }, 30_000);

  it("fast computers (setPace) cut the bot's wait", async () => {
    const { asha, A, B } = await soloWaitingOnBot();
    asha.send({ type: "setPace", fast: true });
    asha.send({ type: "start", gameId: "qwixx" });
    await asha.state((s) => s.room.status === "playing");
    asha.send({ type: "action", action: { type: "roll" } });
    const t0 = Date.now();
    asha.send({ type: "action", action: { type: "passWhite" } });
    await asha.state((s) => (s.view as Q).whiteSubmitted.includes(A));
    await asha.state((s) => (s.view as Q).whiteSubmitted.includes(B), 10_000);
    // A quarter of (0.9–1.8 s think + 4 s dice) ≈ 1.2–1.5 s, against ≥ 4.9 s normally.
    expect(Date.now() - t0).toBeLessThan(3000);
    await asha.close();
  }, 30_000);
});
