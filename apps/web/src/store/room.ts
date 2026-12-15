import type {
  ChatBroadcast,
  ClientMessage,
  ReactionBroadcast,
  ServerMessage,
  StateMessage,
} from "@fg/protocol";
import { create } from "zustand";
import { LOCAL_ROOM, LocalRoom } from "../net/local-room";
import {
  type ConnStatus,
  ReconnectingSocket,
  roomSocketUrl,
  type SocketHandlers,
} from "../net/socket";
import { fastComputers, savedSession, savedToken, saveToken } from "../storage";

interface Toast {
  id: number;
  message: string;
  /** "error" (from the server) or a friendly "hint" (e.g. why a tap did nothing). */
  kind: "error" | "hint";
}

interface RoomStore {
  code: string | null;
  conn: ConnStatus;
  /** Our player id, from `welcome`. */
  me: string | null;
  /** Latest full snapshot from the server. */
  state: StateMessage | null;
  toast: Toast | null;
  /** Set when the server refused to seat us (e.g. game already in progress). */
  joinError: string | null;
  /** Chat log for this room (server resends recent history on every join). */
  chat: ChatBroadcast[];
  /** Chat messages from others not yet seen with the chat panel open. */
  unread: number;
  chatOpen: boolean;
  /** Emoji currently floating on screen. */
  reactions: (ReactionBroadcast & { id: number })[];
  /**
   * Whose screen we're showing ("view as"), or null for our own seat.
   * Only used for open-information games, where every player's view is identical.
   */
  perspective: string | null;

  /** `spectate` asks to watch even if a seat is free (mid-game joiners always watch). */
  connect(code: string, name: string, spectate?: boolean): void;
  disconnect(): void;
  /**
   * Reconnect to the same room, keeping what's on screen: after signing in, the next
   * `hello` carries the session and the seat token, so the server turns this seat into
   * the signed-in player (even mid-game).
   */
  rejoin(): void;
  /** Returns false if the socket isn't open (the intent is dropped, not queued). */
  send(msg: ClientMessage): boolean;
  dismissToast(): void;
  showToast(message: string, kind?: Toast["kind"]): void;
  setPerspective(playerId: string | null): void;
  setChatOpen(open: boolean): void;
}

const MAX_CHAT = 100;
/** Matches the float-up animation in index.css. */
const REACTION_MS = 2500;
let reactionId = 0;
/** Timers that take each reaction off screen; cleared when we leave the room. */
const reactionTimers = new Set<ReturnType<typeof setTimeout>>();
function clearReactionTimers() {
  for (const t of reactionTimers) clearTimeout(t);
  reactionTimers.clear();
}
/**
 * The newest snapshot's seq. The server's seq only goes up, so an older or repeated one
 * (a late message from a socket being replaced) is dropped. Reset on every welcome: a
 * room deleted while idle and created again starts back at 0.
 */
let lastSeq = -1;

// The socket lives outside the store: it isn't render state, just a handle. For the solo
// room on this phone it's a LocalRoom, which runs the room itself (net/local-room.ts).
let socket: ReconnectingSocket | LocalRoom | null = null;
let toastId = 0;

export const useRoom = create<RoomStore>((set, get) => ({
  code: null,
  conn: "closed",
  me: null,
  state: null,
  toast: null,
  joinError: null,
  chat: [],
  unread: 0,
  chatOpen: false,
  reactions: [],
  perspective: null,

  connect(code, name, spectate = false) {
    socket?.close();
    clearReactionTimers();
    lastSeq = -1;
    set({
      code,
      me: null,
      state: null,
      toast: null,
      joinError: null,
      perspective: null,
      reactions: [],
      chat: [],
      unread: 0,
    });

    const handle = (msg: ServerMessage) => {
      switch (msg.type) {
        case "welcome":
          saveToken(msg.roomCode, msg.token);
          lastSeq = -1;
          // History follows every welcome, so start the log fresh.
          set({ me: msg.playerId, joinError: null, chat: [], unread: 0 });
          // Pace is a per-person preference the server doesn't keep across joins: resend it.
          if (fastComputers()) get().send({ type: "setPace", fast: true });
          break;
        case "state": {
          if (msg.seq <= lastSeq) break;
          lastSeq = msg.seq;
          // Drop a "view as" target who isn't in the current game (e.g. after a rematch).
          const { perspective } = get();
          const stale = perspective !== null && !(msg.gamePlayers ?? []).includes(perspective);
          set(stale ? { state: msg, perspective: null } : { state: msg });
          break;
        }
        case "error":
          if (
            !get().me &&
            (msg.code === "GAME_IN_PROGRESS" ||
              msg.code === "ROOM_FULL" ||
              msg.code === "NO_SPECTATORS")
          ) {
            // We were never seated; retrying won't help.
            set({ joinError: msg.message });
            socket?.close();
          } else {
            get().showToast(msg.message);
          }
          break;
        case "reaction": {
          const id = ++reactionId;
          set({ reactions: [...get().reactions, { ...msg, id }].slice(-12) });
          const timer = setTimeout(() => {
            reactionTimers.delete(timer);
            set({ reactions: get().reactions.filter((r) => r.id !== id) });
          }, REACTION_MS);
          reactionTimers.add(timer);
          break;
        }
        case "chat": {
          const { chat, unread, chatOpen, me } = get();
          const isNew = msg.at > (chat.at(-1)?.at ?? 0) && msg.from !== me && !chatOpen;
          set({ chat: [...chat, msg].slice(-MAX_CHAT), unread: isNew ? unread + 1 : unread });
          break;
        }
      }
    };

    const handlers: SocketHandlers = {
      // Re-read the token each time: after the first welcome it's in storage. A signed-in
      // device also sends its session, so the game counts for the leaderboard.
      greeting: () => {
        const session = savedSession();
        return {
          type: "hello",
          name,
          token: savedToken(code),
          spectate,
          ...(session ? { session } : {}),
        };
      },
      onMessage: handle,
      onStatus: (conn) => set({ conn }),
    };
    socket =
      code === LOCAL_ROOM
        ? new LocalRoom(handlers)
        : new ReconnectingSocket(roomSocketUrl(code), handlers);
  },

  disconnect() {
    socket?.close();
    socket = null;
    clearReactionTimers();
    set({
      code: null,
      me: null,
      state: null,
      conn: "closed",
      perspective: null,
      reactions: [],
      chat: [],
      unread: 0,
    });
  },

  rejoin() {
    socket?.reconnect();
  },

  send(msg) {
    return socket?.send(msg) ?? false;
  },

  dismissToast() {
    set({ toast: null });
  },

  showToast(message, kind = "error") {
    set({ toast: { id: ++toastId, message, kind } });
  },

  setPerspective(playerId) {
    set({ perspective: playerId });
  },

  setChatOpen(open) {
    set(open ? { chatOpen: true, unread: 0 } : { chatOpen: false });
  },
}));
