import type { ChatBroadcast, ClientMessage, ServerMessage, StateMessage } from "@fg/protocol";
import { create } from "zustand";
import { type ConnStatus, ReconnectingSocket, roomSocketUrl } from "../net/socket";
import { savedToken, saveToken } from "../storage";

export interface Toast {
  id: number;
  message: string;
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

  connect(code: string, name: string): void;
  disconnect(): void;
  /** Returns false if the socket isn't open (the intent is dropped, not queued). */
  send(msg: ClientMessage): boolean;
  dismissToast(): void;
  setChatOpen(open: boolean): void;
}

const MAX_CHAT = 100;

// The socket lives outside the store: it isn't render state, just a handle.
let socket: ReconnectingSocket | null = null;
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

  connect(code, name) {
    socket?.close();
    set({ code, me: null, state: null, toast: null, joinError: null });

    const handle = (msg: ServerMessage) => {
      switch (msg.type) {
        case "welcome":
          saveToken(msg.roomCode, msg.token);
          // History follows every welcome, so start the log fresh.
          set({ me: msg.playerId, joinError: null, chat: [], unread: 0 });
          break;
        case "state":
          set({ state: msg });
          break;
        case "error":
          if (!get().me && (msg.code === "GAME_IN_PROGRESS" || msg.code === "ROOM_FULL")) {
            // We were never seated; retrying won't help.
            set({ joinError: msg.message });
            socket?.close();
          } else {
            set({ toast: { id: ++toastId, message: msg.message } });
          }
          break;
        case "chat": {
          const { chat, unread, chatOpen, me } = get();
          const isNew = msg.at > (chat.at(-1)?.at ?? 0) && msg.from !== me && !chatOpen;
          set({ chat: [...chat, msg].slice(-MAX_CHAT), unread: isNew ? unread + 1 : unread });
          break;
        }
      }
    };

    socket = new ReconnectingSocket(roomSocketUrl(code), {
      // Re-read the token each time: after the first welcome it's in storage.
      greeting: () => ({ type: "hello", name, token: savedToken(code) }),
      onMessage: handle,
      onStatus: (conn) => set({ conn }),
    });
  },

  disconnect() {
    socket?.close();
    socket = null;
    set({ code: null, me: null, state: null, conn: "closed" });
  },

  send(msg) {
    return socket?.send(msg) ?? false;
  },

  dismissToast() {
    set({ toast: null });
  },

  setChatOpen(open) {
    set(open ? { chatOpen: true, unread: 0 } : { chatOpen: false });
  },
}));
