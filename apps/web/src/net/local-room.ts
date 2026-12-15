// Solo play on the phone, for when there's no network: the same pure room functions the
// server's Durable Object runs (@fg/room), with computers moved by timers instead of DO
// alarms, and the room kept in localStorage instead of DO storage. To the store it looks
// like a socket: `hello` in, `welcome` and full `state` snapshots out, so the room screen
// and every game board work unchanged.

import type { ClientMessage, ErrorCode, ServerMessage } from "@fg/protocol";
import {
  botStep,
  botWaitMs,
  canHurry,
  createRoom,
  finishedGame,
  type GameRecord,
  handle,
  isError,
  join,
  loadRoom,
  type RoomDeps,
  type RoomState,
  type SavedRoom,
  stateFor,
} from "@fg/room";
import {
  addPendingResult,
  forgetLocalRoom,
  savedLocalRoom,
  savedMe,
  saveLocalRoom,
} from "../storage";
import { uploadResults } from "./accounts";
import type { SocketHandlers } from "./socket";

/**
 * The local room's code. Real room codes never contain an O (`ROOM_CODE_ALPHABET`), so
 * this can't be a server room's code.
 */
export const LOCAL_ROOM = "SOLO";

const randomId = (length: number) =>
  Array.from({ length }, () => Math.floor(Math.random() * 36).toString(36)).join("");

const DEPS: RoomDeps = {
  ctx: () => ({ random: Math.random, now: Date.now() }),
  newIdentity: () => ({ id: randomId(8), token: randomId(24) }),
};

/** The room saved on this phone, or a new one. A save that can't be read starts afresh. */
function load(): RoomState {
  try {
    const saved = savedLocalRoom() as SavedRoom | null;
    const room = saved && Array.isArray(saved.players) ? loadRoom(saved) : null;
    if (room?.code === LOCAL_ROOM) return room;
  } catch (e) {
    console.error("Couldn't load the solo game on this phone", e);
  }
  return createRoom(LOCAL_ROOM, Date.now());
}

/**
 * A room that's safe to keep: its snapshot, the computers' wait, and the game it just
 * finished (for the leaderboard), already worked out.
 */
interface Ready {
  snapshot: ServerMessage;
  wait: number | null;
  finished: GameRecord | null;
}

/**
 * Queue a finished game for the leaderboard (`fg:pending-results`) and try to send it now.
 * A guest's waits for them to make a profile on this phone.
 */
function queueResult(game: GameRecord): void {
  // One person plays here, signed in or a guest.
  const me = game.players[0] ?? game.guests[0];
  if (!me || !game.botLevel) return;
  addPendingResult({
    clientId: randomId(24),
    profileId: game.players[0]?.profileId ?? null,
    gameId: game.gameId,
    finishedAt: Date.now(),
    bots: game.bots,
    botLevel: game.botLevel,
    won: me.won,
    score: me.score,
  });
  void uploadResults();
}

export class LocalRoom {
  private room = load();
  private me: string | null = null;
  private botTimer: ReturnType<typeof setTimeout> | undefined;
  private stopped = false;

  constructor(private readonly h: SocketHandlers) {
    h.onStatus("open");
    this.receive(h.greeting());
  }

  send(msg: ClientMessage): boolean {
    if (this.stopped) return false;
    this.receive(msg);
    return true;
  }

  close(): void {
    this.stopped = true;
    clearTimeout(this.botTimer);
    this.h.onStatus("closed");
  }

  /** Say hello again (after signing in, so the seat becomes the profile's). */
  reconnect(): void {
    if (!this.stopped) this.receive(this.h.greeting());
  }

  private receive(msg: ClientMessage) {
    if (msg.type === "hello") {
      if (this.hello(msg)) return;
      // The saved game can't be joined or shown (say, a game's rules changed and its saved
      // state no longer fits): start afresh rather than fail on every visit.
      forgetLocalRoom();
      this.room = createRoom(LOCAL_ROOM, Date.now());
      this.hello(msg);
      return;
    }
    if (!this.me) return this.fail("NOT_JOINED", "Send hello first");
    switch (msg.type) {
      case "hurry":
        // Space bar: the computer that's thinking moves now.
        if (this.botTimer !== undefined && canHurry(this.room, this.me)) {
          clearTimeout(this.botTimer);
          this.botTimer = undefined;
          this.moveBots();
        }
        return;
      case "react":
        return this.emit({ type: "reaction", from: this.me, emoji: msg.emoji });
      case "chat":
        return; // Nobody to talk to.
      default: {
        const out = handle(this.room, this.me, msg, DEPS);
        if (isError(out)) return this.fail(out.error, out.message);
        if (out.room !== this.room) this.commit(out.room);
      }
    }
  }

  /** Seat the person on this phone. False if this room can't take them or be shown. */
  private hello(msg: Extract<ClientMessage, { type: "hello" }>): boolean {
    // The server looks the session up; here the phone's own record of who's signed in is it.
    const profile = msg.session ? savedMe() : null;
    // Only one person ever plays here, so a hello is always them: their seat, whatever
    // token it brings (React's dev double-mount says hello before a token is kept).
    const seat = this.room.players.find((p) => !p.bot)?.token ?? msg.token;
    let out: ReturnType<typeof join>;
    try {
      out = join(this.room, profile?.name ?? msg.name, seat, DEPS.newIdentity, false, profile?.id);
    } catch (e) {
      console.error("Couldn't open the solo game on this phone", e);
      return false;
    }
    if (isError(out)) return false;
    const next = this.prepare(out.room, out.player.id);
    if (!next) return false;
    this.me = out.player.id;
    this.emit({
      type: "welcome",
      playerId: out.player.id,
      token: out.player.token,
      roomCode: LOCAL_ROOM,
      role: out.role,
    });
    this.keep(out.room, next);
    return true;
  }

  /**
   * Keep `next`, show it, and wake the computers, as the DO's commit() does: game code
   * (the snapshot, the computers' wait) runs first, so a room that can't be shown is
   * never kept.
   */
  private commit(next: RoomState) {
    if (!this.me) return;
    const ready = this.prepare(next, this.me);
    if (!ready) return this.fail("INTERNAL", "Something went wrong in this game.");
    this.keep(next, ready);
  }

  /** The game code a commit runs: `me`'s snapshot and the computers' wait. Null if it throws. */
  private prepare(next: RoomState, me: string): Ready | null {
    try {
      return {
        snapshot: stateFor(next, me),
        wait: botWaitMs(next, this.room, Math.random),
        finished: finishedGame(this.room, next),
      };
    } catch (e) {
      console.error("Solo game failed", e);
      return null;
    }
  }

  private keep(next: RoomState, { snapshot, wait, finished }: Ready) {
    this.room = next;
    saveLocalRoom(next);
    if (finished) queueResult(finished);
    this.emit(snapshot);
    this.scheduleBots(wait);
  }

  /** A computer move already waiting is left alone, so a quick human doesn't delay it. */
  private scheduleBots(wait: number | null): void {
    if (wait === null) {
      clearTimeout(this.botTimer);
      this.botTimer = undefined;
    } else if (this.botTimer === undefined) {
      this.botTimer = setTimeout(() => {
        this.botTimer = undefined;
        this.moveBots();
      }, wait);
    }
  }

  private moveBots() {
    if (this.stopped) return;
    const out = botStep(this.room, DEPS.ctx());
    if (out && !isError(out)) return this.commit(out.room);
    // Nobody moved (as in the DO's alarm): try again after the usual wait, if still due.
    try {
      this.scheduleBots(botWaitMs(this.room, null, Math.random));
    } catch (e) {
      console.error("Computer move failed", e);
    }
  }

  private fail(code: ErrorCode, message: string): void {
    this.emit({ type: "error", code, message });
  }

  /** Delivered after the current call returns, as a network would: never re-entrantly. */
  private emit(msg: ServerMessage): void {
    queueMicrotask(() => {
      if (!this.stopped) this.h.onMessage(msg);
    });
  }
}
