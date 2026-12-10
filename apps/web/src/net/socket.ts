import { type ClientMessage, PING, PONG, type ServerMessage } from "@fg/protocol";

export type ConnStatus = "connecting" | "open" | "reconnecting" | "closed";

export interface SocketHandlers {
  /** Called on every (re)connect; its result is sent first. Used for `hello`. */
  greeting(): ClientMessage;
  onMessage(msg: ServerMessage): void;
  onStatus(status: ConnStatus): void;
}

const PING_EVERY_MS = 25_000;
/** If nothing (not even a pong) arrives for this long, assume the connection is dead. */
const SILENCE_LIMIT_MS = 60_000;

/**
 * Exponential backoff with "equal jitter": half the delay is fixed, half random.
 * The randomness stops every family member's phone from retrying in lockstep.
 */
export function backoffDelay(attempt: number, random: () => number = Math.random): number {
  const ceiling = Math.min(30_000, 500 * 2 ** attempt);
  return ceiling / 2 + random() * (ceiling / 2);
}

/** A WebSocket that reconnects by itself until close() is called. */
export class ReconnectingSocket {
  private ws: WebSocket | null = null;
  private attempt = 0;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private pingTimer: ReturnType<typeof setInterval> | undefined;
  private lastHeard = 0;
  private stopped = false;

  constructor(
    private readonly url: string,
    private readonly h: SocketHandlers,
  ) {
    // Phones suspend background tabs and silently drop sockets. Reconnect right away
    // when the tab comes back or the network returns, instead of waiting for backoff.
    window.addEventListener("online", this.reconnectNow);
    window.addEventListener("offline", this.dropNow);
    document.addEventListener("visibilitychange", this.reconnectNow);
    this.open();
  }

  send(msg: ClientMessage): boolean {
    if (this.ws?.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify(msg));
    return true;
  }

  close(): void {
    this.stopped = true;
    window.removeEventListener("online", this.reconnectNow);
    window.removeEventListener("offline", this.dropNow);
    document.removeEventListener("visibilitychange", this.reconnectNow);
    clearTimeout(this.retryTimer);
    clearInterval(this.pingTimer);
    this.ws?.close();
    this.h.onStatus("closed");
  }

  private open(): void {
    this.h.onStatus(this.attempt === 0 ? "connecting" : "reconnecting");
    const ws = new WebSocket(this.url);
    this.ws = ws;

    ws.onopen = () => {
      this.attempt = 0;
      this.lastHeard = Date.now();
      this.h.onStatus("open");
      ws.send(JSON.stringify(this.h.greeting()));
      clearInterval(this.pingTimer);
      this.pingTimer = setInterval(() => {
        if (Date.now() - this.lastHeard > SILENCE_LIMIT_MS) ws.close();
        else if (ws.readyState === WebSocket.OPEN) ws.send(PING);
      }, PING_EVERY_MS);
    };

    ws.onmessage = (e) => {
      // A socket we've already replaced (e.g. a slow close after reconnectNow) may still
      // deliver: its messages are older than the new socket's, so drop them.
      if (this.ws !== ws) return;
      this.lastHeard = Date.now();
      if (e.data === PONG) return;
      let msg: ServerMessage;
      try {
        msg = JSON.parse(String(e.data)) as ServerMessage;
      } catch {
        return; // Ignore anything that isn't JSON.
      }
      // Outside the try: a bug in the handler should surface, not pass for bad JSON.
      this.h.onMessage(msg);
    };

    // "error" is always followed by "close", so all retry logic lives here.
    ws.onclose = () => {
      clearInterval(this.pingTimer);
      if (this.stopped || this.ws !== ws) return;
      this.ws = null;
      this.h.onStatus("reconnecting");
      this.retryTimer = setTimeout(() => this.open(), backoffDelay(this.attempt++));
    };
  }

  /** The OS says the network is gone: don't wait for the silence timeout to notice. */
  private dropNow = (): void => {
    this.ws?.close();
  };

  private reconnectNow = (): void => {
    if (this.stopped || document.visibilityState !== "visible") return;
    const state = this.ws?.readyState;
    if (state === WebSocket.OPEN || state === WebSocket.CONNECTING) return;
    clearTimeout(this.retryTimer);
    this.attempt = 0;
    this.open();
  };
}

/** Same-origin WebSocket URL for a room (Vite proxies /api to wrangler in dev). */
export function roomSocketUrl(code: string): string {
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${location.host}/api/rooms/${code}/ws`;
}
