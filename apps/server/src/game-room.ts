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
  botStep,
  canHurry,
  chat,
  createRoom,
  dueBots,
  fastPace,
  finishedGame,
  handle,
  isError,
  join,
  loadRoom,
  type RoomDeps,
  type RoomState,
  type SavedRoom,
  setConnected,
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
/** Minimum gap between one player's emoji reactions; faster ones are dropped. */
const REACTION_GAP_MS = 500;
/** The outside world, as the pure room functions see it. */
const DEPS: RoomDeps = { ctx: serverCtx, newIdentity };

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
      // Rooms saved by an earlier deploy are upgraded here (see loadRoom).
      const saved = await ctx.storage.get<SavedRoom>("room");
      this.room = loadRoom(saved);
      // An upgrade that sent a game back to the lobby (seq bumped) is saved at once, so
      // storage matches what players are shown, and the reset doesn't repeat on every wake.
      if (saved && this.room && this.room.seq !== saved.seq)
        await ctx.storage.put("room", this.room);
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
    try {
      await this.onMessage(ws, data);
    } catch (e) {
      // Last line of defence (e.g. a game's viewFor throwing while snapshots are built).
      // commit() builds every snapshot before saving, so the stored room is unchanged.
      console.error("Message failed", e);
      send(ws, error("INTERNAL", "Something went wrong on the server."));
    }
  }

  private async onMessage(ws: WebSocket, data: string | ArrayBuffer): Promise<void> {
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
      const welcome: ServerMessage = {
        type: "welcome",
        playerId: out.player.id,
        token: out.player.token,
        roomCode: room.code,
        role: out.role,
      };
      try {
        // The welcome goes out only once the join is saved, just ahead of the snapshot.
        await this.commit(out.room, { ws, msg: welcome });
      } catch (e) {
        // The join wasn't saved: don't leave this socket bound to a player who isn't there.
        ws.serializeAttachment({ playerId: null } satisfies Attachment);
        throw e;
      }
      // Catch the (re)joining player up on recent chat.
      for (const entry of out.room.chat) send(ws, entry);
      return;
    }

    if (!playerId) return send(ws, error("NOT_JOINED", "Send hello first"));

    switch (msg.type) {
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
      default: {
        // Everything else is a pure room change; the same object back means "no change".
        const out = handle(room, playerId, msg, DEPS);
        if (isError(out)) return send(ws, error(out.error, out.message));
        if (out.room !== room) await this.commit(out.room);
        return;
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
    if (next === this.room) return;
    try {
      await this.commit(next);
    } catch (e) {
      // The game can't be shown (a bug in its viewFor), but who's online must still be
      // recorded, or computers would keep playing to an empty room.
      console.error("Couldn't send a disconnect", e);
      await this.save(next);
    }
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
      try {
        const out = botStep(this.room, serverCtx());
        if (out && !isError(out)) await this.commit(out.room);
        else await this.scheduleBots(this.botWaitMs(this.room));
        // No computer is due after all (e.g. the room was sent back to the lobby on load):
        // the alarm that just fired was the only one, so set the idle cleanup again.
        if (this.botDueAt === null) await this.ctx.storage.setAlarm(Date.now() + ROOM_IDLE_MS);
      } catch (e) {
        // Don't rethrow: the runtime would retry the alarm and hit the same bug again.
        // The game waits until someone acts (or restarts it); the idle cleanup still runs.
        console.error("Computer move failed", e);
        await this.ctx.storage.setAlarm(Date.now() + ROOM_IDLE_MS);
      }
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
  private async commit(
    room: RoomState,
    first?: { ws: WebSocket; msg: ServerMessage },
  ): Promise<void> {
    const prev = this.room;
    // Everything that runs game code (viewFor, activePlayers, botPauseMs, result) happens
    // *before* saving. If any of it throws, we stop here with the old room still stored:
    // a room nobody can be shown is never saved, and "commit threw" always means "nothing
    // changed".
    const outgoing = this.ctx.getWebSockets().flatMap((ws) => {
      const { playerId } = ws.deserializeAttachment() as Attachment;
      return playerId ? [{ ws, msg: stateFor(room, playerId) }] : [];
    });
    const botWait = this.botWaitMs(room, prev);
    const record = finishedGame(prev, room);

    await this.save(room);
    // From here on the room is saved, so nothing below may throw: callers treat a throw
    // as "nothing changed" (the hello path unbinds the socket, the alarm path falls back
    // to the idle alarm).
    if (first) send(first.ws, first.msg);
    for (const { ws, msg } of outgoing) send(ws, msg);
    try {
      await this.scheduleBots(botWait);
    } catch (e) {
      console.error("Couldn't schedule the computer players", e);
    }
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
  private async scheduleBots(waitMs: number | null): Promise<void> {
    if (waitMs === null) {
      if (this.botDueAt !== null) {
        await this.setBotDue(null);
        await this.ctx.storage.setAlarm(Date.now() + ROOM_IDLE_MS);
      }
      return;
    }
    if (this.botDueAt !== null) return;
    // At least 1 ms ahead. Inside alarm() the Workers clock still reads the time the alarm
    // fired, so with no wait (BOT_PACE=0) `due` would equal that time, and the runtime
    // clears an alarm left at the time that just fired: the next bot would never move.
    const due = Math.max(Math.round(Date.now() + waitMs), Date.now() + 1);
    await this.setBotDue(due);
    await this.ctx.storage.setAlarm(due);
  }

  /**
   * How long until the next computer should move after `prev → room`, or null if no
   * computer is due. Runs game code (activePlayers, botPauseMs), so commit() calls it
   * before saving.
   */
  private botWaitMs(room: RoomState, prev?: RoomState | null): number | null {
    if (dueBots(room).length === 0) return null;
    const think = BOT_THINK_MS.min + Math.random() * (BOT_THINK_MS.max - BOT_THINK_MS.min);
    const pause = gamePause(prev, room);
    // Everyone at the table asked for fast computers: a fraction of the usual wait.
    const scale = fastPace(room) ? fastScale(this.env) : 1;
    return (think + pause) * scale;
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
