import { DurableObject } from "cloudflare:workers";
import {
  clientMessageSchema,
  MAX_MESSAGE_BYTES,
  PING,
  PONG,
  type ServerMessage,
} from "@fg/protocol";
import { newIdentity, serverCtx } from "./ids";
import {
  act,
  chat,
  createRoom,
  isError,
  join,
  type RoomState,
  rematch,
  setConnected,
  sit,
  skip,
  start,
  stateFor,
} from "./room";

/** A room with nobody connected for this long is deleted (and its code can be reused). */
const ROOM_IDLE_MS = 24 * 60 * 60 * 1000;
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
export class GameRoom extends DurableObject<Env> {
  private room: RoomState | null = null;
  /** In memory only: forgetting this on hibernation is harmless. */
  private lastReaction = new Map<string, number>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Holds back all events until the room is loaded (also after waking from hibernation).
    ctx.blockConcurrencyWhile(async () => {
      this.room = (await ctx.storage.get<RoomState>("room")) ?? null;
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
      const out = join(room, msg.name, msg.token, newIdentity, msg.spectate);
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
        const out = start(room, playerId, msg.gameId, serverCtx());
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

  /** Persist, then send every joined socket its own view. */
  private async commit(room: RoomState): Promise<void> {
    await this.save(room);
    for (const ws of this.ctx.getWebSockets()) {
      const { playerId } = ws.deserializeAttachment() as Attachment;
      if (playerId) send(ws, stateFor(room, playerId));
    }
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
    await this.ctx.storage.setAlarm(Date.now() + ROOM_IDLE_MS);
  }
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
