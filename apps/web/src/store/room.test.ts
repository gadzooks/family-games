// @vitest-environment happy-dom
// The room store's side of sync: which snapshots it keeps, and what it forgets on leaving.
// The socket is a fake, so these tests play the server's messages directly.
import type { ServerMessage, StateMessage } from "@fg/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeWebSocket } from "../net/fake-web-socket";
import { useRoom } from "./room";

const welcome: ServerMessage = {
  type: "welcome",
  playerId: "p1",
  token: "tok",
  roomCode: "KQRT",
  role: "player",
};
/** Only seq matters to the store's sync; the rest is left out. */
const snapshot = (seq: number) => ({ type: "state", seq, room: {} }) as unknown as StateMessage;

function join(): FakeWebSocket {
  useRoom.getState().connect("KQRT", "Asha");
  const ws = FakeWebSocket.latest();
  ws.accept();
  ws.receive(welcome);
  return ws;
}

describe("room store", () => {
  beforeEach(() => {
    FakeWebSocket.made = [];
    vi.stubGlobal("WebSocket", FakeWebSocket);
    vi.useFakeTimers();
    localStorage.clear();
  });
  afterEach(() => {
    useRoom.getState().disconnect();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const seq = () => useRoom.getState().state?.seq;

  it("drops a snapshot that is older than, or the same as, the one it holds", () => {
    const ws = join();
    ws.receive(snapshot(5));
    const held = useRoom.getState().state;
    ws.receive(snapshot(4));
    ws.receive(snapshot(5));
    expect(useRoom.getState().state).toBe(held);
    ws.receive(snapshot(6));
    expect(seq()).toBe(6);
  });

  it("starts counting again on welcome (a room recreated after going idle starts at 0)", () => {
    const ws = join();
    ws.receive(snapshot(9));
    ws.receive(welcome);
    ws.receive(snapshot(0));
    expect(seq()).toBe(0);
  });

  it("doesn't carry one room's chat into the next", () => {
    const ws = join();
    ws.receive({ type: "chat", from: "p2", text: "hi", at: 1 });
    useRoom.getState().connect("WXYZ", "Asha");
    expect(useRoom.getState().chat).toEqual([]);
    expect(useRoom.getState().unread).toBe(0);
  });

  it("forgets chat and floating reactions on leaving, and leaves no timers behind", () => {
    const ws = join();
    ws.receive({ type: "chat", from: "p2", text: "hi", at: 1 });
    ws.receive({ type: "reaction", from: "p2", emoji: "🎉" });
    expect(useRoom.getState().chat).toHaveLength(1);
    expect(useRoom.getState().reactions).toHaveLength(1);
    useRoom.getState().disconnect();
    expect(useRoom.getState().chat).toEqual([]);
    expect(useRoom.getState().reactions).toEqual([]);
    expect(useRoom.getState().unread).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});
