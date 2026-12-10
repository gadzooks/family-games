import { DurableObject } from "cloudflare:workers";
import { getGame } from "@fg/games";
import {
  clientMessageSchema,
  MAX_MESSAGE_BYTES,
  PING,
  PONG,
  type ServerMessage,
} from "@fg/protocol";
import { profileForSession, recordGame } from "./accounts";
import { newIdentity, serverCtx } from "./ids";
import {
  act,
  addBot,
  botStep,
  canHurry,
  chat,
  createRoom,
  dueBots,
  fastPace,
  finishedGame,
  isError,
  join,
  type RoomState,
  rematch,
  removeBot,
  restartRound,
  setBotLevel,
  setConnected,
  setPace,
  sit,
  skip,
  start,
  stateFor,
} from "./room";

/** A room with nobody connected for this long is deleted (and its code can be reused). */
const ROOM_IDLE_MS = 24 * 60 * 60 * 1000;
/** How long a computer player "thinks" before moving, so humans can follow along. */
const BOT_THINK_MS = { min: 900, max: 1800 };
/** With "fast computers" on for everyone seated, bots wait this fraction of the usual time. */
const FAST_PACE = 0.25;
/**
 * Optional override for FAST_PACE, read from the Worker's environment (`env.BOT_PACE`).
 * Worker "vars" are plain strings handed to the Worker at startup; the dev script sets
 * this one with `wrangler dev --var BOT_PACE:…` so browser tests don't sit waiting on
 * computers. Deployed Workers don't set it, so staging and production keep FAST_PACE.
 */
type RoomEnv = Env & { BOT_PACE?: string };
function fastScale(env: RoomEnv): number {
  const n = Number(env.BOT_PACE);
  return env.BOT_PACE !== undefined && Number.isFinite(n) && n >= 0 ? n : FAST_PACE;
}
/**
 * Extra wait when a bot acts on fresh dice: the web app's roll animation takes up to
 * ~4 s, and a bot shouldn't cross a number before the dice have landed on screen.
 * Kept here (not in the game) because it's about pacing for viewers, not the rules.
 */
const AFTER_ROLL_MS = 4000;
/** Minimum gap between one player's emoji reactions; faster ones are dropped. */
const REACTION_GAP_MS = 500;

/**
 * Data attached to each WebSocket. Stored with serializeAttachment() so it survives
 * hibernation: when the DO is evicted from memory, sockets stay open, and on the next
 * message a fresh instance is constructed — instance fields are gone, attachments aren't.
 */
interface Attachment {
  playerId: string | null; // null until the socket sends `hello` (players and spectators alike)
}

/**
 * One instance per room code (the Worker addresses it with `ROOM.getByName(code)`).
 * Cloudflare guarantees a single instance per name worldwide, and delivers events to
 * it one at a time, so there are no races between players' messages.
 */
export class GameRoom extends DurableObject<RoomEnv> {
  private room: RoomState | null = null;
  /** When the pending bot move is due (epoch ms), or null. Mirrored in storage. */
  private botDueAt: number | null = null;
  /** In memory only: forgetting this on hibernation is harmless. */
  private lastReaction = new Map<string, number>();

  constructor(ctx: DurableObjectState, env: RoomEnv) {
    super(ctx, env);
    // Holds back all events until the room is loaded (also after waking from hibernation).
    ctx.blockConcurrencyWhile(async () => {
      this.room = (await ctx.storage.get<RoomState>("room")) ?? null;
      this.botDueAt = (await ctx.storage.get<number>("botDueAt")) ?? null;
    });
    // Keep-alive: the runtime answers the literal text "ping" with "pong" itself,
    // without waking this object from hibernation or calling webSocketMessage.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
  }

  /** RPC: does this room exist (has it been claimed)? */
  async exists(): Promise<boolean> {
    return this.room !== null;
  }

  /** RPC, called by the Worker on room creation. False if the code is already taken. */
  async claim(code: string): Promise<boolean> {
    if (this.room) return false;
    await this.save(createRoom(code, Date.now()));
    return true;
  }

  /** The Worker forwards WebSocket upgrade requests here. */
  override async fetch(request: Request): Promise<Response> {
    if (!this.room) return new Response("Room not found", { status: 404 });
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected WebSocket", { status: 426 });
    }
    const { 0: client, 1: server } = new WebSocketPair();
    // acceptWebSocket (vs. server.accept()) opts into the Hibernation API: the runtime
    // owns the socket and calls webSocketMessage/Close below, so the DO can sleep while idle.
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ playerId: null } satisfies Attachment);
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer): Promise<void> {
    const room = this.room;
    if (!room) return;
    if (typeof data !== "string" || data.length > MAX_MESSAGE_BYTES) {
      return send(ws, error("BAD_MESSAGE", "Expected a small JSON text message"));
    }
    let json: unknown;
    try {
      json = JSON.parse(data);
    } catch {
      return send(ws, error("BAD_MESSAGE", "Invalid JSON"));
    }
    const parsed = clientMessageSchema.safeParse(json);
    if (!parsed.success) return send(ws, error("BAD_MESSAGE", "Unrecognized message"));
    const msg = parsed.data;

    const { playerId } = ws.deserializeAttachment() as Attachment;

    if (msg.type === "hello") {
      if (playerId) return send(ws, error("ALREADY_JOINED", "Already joined"));
      const profile = msg.session ? await this.profileFor(msg.session) : null;
      // A D1 query is outside I/O, which (unlike this object's own storage) doesn't hold
      // back other events: another message may have changed the room meanwhile. Re-read it.
      const current = this.room;
      if (!current) return;
      const out = join(
        current,
        profile?.name ?? msg.name,
        msg.token,
        newIdentity,
        msg.spectate,
        profile?.id,
      );
      if (isError(out)) return send(ws, error(out.error, out.message));
      ws.serializeAttachment({ playerId: out.player.id } satisfies Attachment);
      send(ws, {
        type: "welcome",
        playerId: out.player.id,
        token: out.player.token,
        roomCode: room.code,
        role: out.role,
      });
      await this.commit(out.room);
      // Catch the (re)joining player up on recent chat.
      for (const entry of out.room.chat ?? []) send(ws, entry);
      return;
    }

    if (!playerId) return send(ws, error("NOT_JOINED", "Send hello first"));

    switch (msg.type) {
      case "start": {
        const out = start(room, playerId, msg.gameId, serverCtx(), msg.options);
        return isError(out) ? send(ws, error(out.error, out.message)) : this.commit(out.room);
      }
      case "action": {
        const out = act(room, playerId, msg.action, serverCtx());
        return isError(out) ? send(ws, error(out.error, out.message)) : this.commit(out.room);
      }
      case "rematch": {
        const out = rematch(room, playerId, serverCtx());
        return isError(out) ? send(ws, error(out.error, out.message)) : this.commit(out.room);
      }
      case "sit": {
        const out = sit(room, playerId);
        return isError(out) ? send(ws, error(out.error, out.message)) : this.commit(out.room);
      }
      case "addBot": {
        const out = addBot(room, playerId, newIdentity);
        return isError(out) ? send(ws, error(out.error, out.message)) : this.commit(out.room);
      }
      case "removeBot": {
        const out = removeBot(room, playerId, msg.playerId);
        return isError(out) ? send(ws, error(out.error, out.message)) : this.commit(out.room);
      }
      case "setBotLevel": {
        const out = setBotLevel(room, playerId, msg.level);
        return isError(out) ? send(ws, error(out.error, out.message)) : this.commit(out.room);
      }
      case "restartRound": {
        // A pending bot alarm needs no reset: botStep always works on the current state.
        const out = restartRound(room, playerId, serverCtx());
        return isError(out) ? send(ws, error(out.error, out.message)) : this.commit(out.room);
      }
      case "setPace": {
        const out = setPace(room, playerId, msg.fast);
        if (isError(out)) return send(ws, error(out.error, out.message));
        return out.room === room ? undefined : this.commit(out.room);
      }
      case "hurry": {
        // Solo only, and only while a computer is thinking: move it now. Anything else is a
        // harmless no-op (a Space press in a room with other people just does nothing).
        if (!canHurry(room, playerId) || this.botDueAt === null) return;
        const now = Date.now();
        if (this.botDueAt - now < 100) return;
        await this.setBotDue(now);
        await this.ctx.storage.setAlarm(now);
        return;
      }
      case "skip": {
        const out = skip(room, playerId, serverCtx());
        return isError(out) ? send(ws, error(out.error, out.message)) : this.commit(out.room);
      }
      case "react": {
        // Fire-and-forget: nothing is saved and seq doesn't move.
        const now = Date.now();
        if (now - (this.lastReaction.get(playerId) ?? 0) < REACTION_GAP_MS) return;
        this.lastReaction.set(playerId, now);
        return this.broadcast({ type: "reaction", from: playerId, emoji: msg.emoji });
      }
      case "chat": {
        const out = chat(room, playerId, msg.text, Date.now());
        if (isError(out)) return send(ws, error(out.error, out.message));
        await this.save(out.room);
        return this.broadcast(out.entry);
      }
    }
  }

  override async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    // Complete the close handshake. Without this the client waits ~10s for our close
    // frame. 1005/1006 are "no code"/"abnormal" markers that may not be sent on the wire.
    try {
      ws.close(code === 1005 || code === 1006 ? 1000 : code, reason);
    } catch {
      // Already closed.
    }
    await this.disconnect(ws);
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    await this.disconnect(ws);
  }

  /** A player stays "connected" while any of their sockets (e.g. two tabs) is still open. */
  private async disconnect(closing: WebSocket): Promise<void> {
    const { playerId } = closing.deserializeAttachment() as Attachment;
    if (!this.room || !playerId) return;
    const stillOpen = this.ctx
      .getWebSockets()
      .some(
        (ws) =>
          ws !== closing &&
          ws.readyState === WebSocket.OPEN &&
          (ws.deserializeAttachment() as Attachment).playerId === playerId,
      );
    if (stillOpen) return;
    const next = setConnected(this.room, playerId, false);
    if (next !== this.room) await this.commit(next);
  }

  /**
   * Alarms are a Durable Object's timer: the runtime wakes the object at the scheduled
   * time (even from hibernation) and calls this. Each save pushes the alarm 24h out,
   * so it only fires after a full idle day.
   */
  override async alarm(): Promise<void> {
    // One alarm, two jobs: a pending bot move, or the idle-room cleanup.
    // The alarm is only ever set for the bot's due time while one is pending, so just
    // move. (Don't compare with Date.now(): the Workers clock is coarse, and re-setting
    // the alarm for the moment that just fired can leave no alarm at all.)
    if (this.botDueAt !== null && this.room) {
      await this.setBotDue(null);
      const out = botStep(this.room, serverCtx());
      if (out && !isError(out)) await this.commit(out.room);
      else await this.scheduleNext(this.room);
      return;
    }
    const anyoneHere = this.ctx
      .getWebSockets()
      .some((ws) => (ws.deserializeAttachment() as Attachment).playerId !== null);
    if (anyoneHere) {
      await this.ctx.storage.setAlarm(Date.now() + ROOM_IDLE_MS);
      return;
    }
    for (const ws of this.ctx.getWebSockets()) ws.close(1000, "Room closed");
    await this.ctx.storage.deleteAll();
    this.room = null;
  }

  /**
   * Persist, send every joined socket its own view, then wake any bot that's up next.
   * A game that just ended is saved to the leaderboard last, so nobody waits on it.
   */
  private async commit(room: RoomState): Promise<void> {
    const prev = this.room;
    await this.save(room);
    for (const ws of this.ctx.getWebSockets()) {
      const { playerId } = ws.deserializeAttachment() as Attachment;
      if (playerId) send(ws, stateFor(room, playerId));
    }
    await this.scheduleNext(room, prev);
    const record = finishedGame(prev, room);
    if (record) {
      try {
        await recordGame(this.env.DB, record, Date.now());
      } catch (e) {
        // The game itself is fine; only its leaderboard entry is lost.
        console.error("Couldn't record a finished game", e);
      }
    }
  }

  /** The signed-in profile for a `hello` session, or null (unknown, or D1 unreachable). */
  private async profileFor(session: string) {
    try {
      return await profileForSession(this.env.DB, session);
    } catch (e) {
      console.error("Couldn't look up a session; joining as a guest", e);
      return null;
    }
  }

  /**
   * Computer players move from the alarm, not setTimeout: an alarm is stored with the
   * object, so it fires (waking the DO from hibernation, or after an eviction) even if
   * nothing else happens. A timer would be lost whenever the instance is.
   *
   * A bot move that's already scheduled is left alone, so a human acting in the
   * meantime doesn't keep pushing the bots back.
   */
  private async scheduleNext(room: RoomState, prev?: RoomState | null): Promise<void> {
    if (dueBots(room).length === 0) {
      if (this.botDueAt !== null) {
        await this.setBotDue(null);
        await this.ctx.storage.setAlarm(Date.now() + ROOM_IDLE_MS);
      }
      return;
    }
    if (this.botDueAt !== null) return;
    const think = BOT_THINK_MS.min + Math.random() * (BOT_THINK_MS.max - BOT_THINK_MS.min);
    const pause = (freshRoll(prev, room) ? AFTER_ROLL_MS : 0) + gamePause(prev, room);
    // Everyone at the table asked for fast computers: a fraction of the usual wait.
    const scale = fastPace(room) ? fastScale(this.env) : 1;
    // At least 1 ms ahead. Inside alarm() the Workers clock still reads the time the alarm
    // fired, so with no wait (BOT_PACE=0) `due` would equal that time, and the runtime
    // clears an alarm left at the time that just fired: the next bot would never move.
    const due = Math.max(Math.round(Date.now() + (think + pause) * scale), Date.now() + 1);
    await this.setBotDue(due);
    await this.ctx.storage.setAlarm(due);
  }

  private async setBotDue(at: number | null): Promise<void> {
    this.botDueAt = at;
    if (at === null) await this.ctx.storage.delete("botDueAt");
    else await this.ctx.storage.put("botDueAt", at);
  }

  /** Send the same message to every joined socket. */
  private broadcast(msg: ServerMessage): void {
    for (const ws of this.ctx.getWebSockets()) {
      if ((ws.deserializeAttachment() as Attachment).playerId) send(ws, msg);
    }
  }

  private async save(room: RoomState): Promise<void> {
    this.room = room;
    await this.ctx.storage.put("room", room);
    // While a bot move is pending the alarm belongs to it; the idle alarm is set again after.
    if (this.botDueAt === null) await this.ctx.storage.setAlarm(Date.now() + ROOM_IDLE_MS);
  }
}

/**
 * Did dice just get rolled? Game-agnostic guess: the game view has a `dice` field and
 * it changed. (Games without dice never match, and just get the normal think time.)
 */
function freshRoll(prev: RoomState | null | undefined, next: RoomState): boolean {
  const dice = (r: RoomState | null | undefined) =>
    JSON.stringify((r?.game?.state as { dice?: unknown } | undefined)?.dice ?? null);
  return next.game !== undefined && dice(next) !== "null" && dice(prev) !== dice(next);
}

/** The game's own pacing hint (GameDefinition.botPauseMs) for the change prev → next. */
function gamePause(prev: RoomState | null | undefined, next: RoomState): number {
  const a = prev?.game;
  const b = next.game;
  if (!a || !b || a.id !== b.id) return 0;
  return getGame(b.id)?.botPauseMs?.(a.state, b.state) ?? 0;
}

function send(ws: WebSocket, msg: ServerMessage): void {
  try {
    ws.send(JSON.stringify(msg));
  } catch {
    // Socket already closing; its close handler will update the room.
  }
}

function error(
  code: Extract<ServerMessage, { type: "error" }>["code"],
  message: string,
): ServerMessage {
  return { type: "error", code, message };
}
