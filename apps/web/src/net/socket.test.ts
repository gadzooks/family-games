// @vitest-environment happy-dom
import type { ServerMessage } from "@fg/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeWebSocket } from "./fake-web-socket";
import { backoffDelay, ReconnectingSocket } from "./socket";

describe("backoffDelay", () => {
  it("grows exponentially between half and full ceiling", () => {
    expect(backoffDelay(0, () => 0)).toBe(250);
    expect(backoffDelay(0, () => 1)).toBe(500);
    expect(backoffDelay(3, () => 0)).toBe(2000);
    expect(backoffDelay(3, () => 1)).toBe(4000);
  });

  it("caps at 30 seconds", () => {
    expect(backoffDelay(50, () => 1)).toBe(30_000);
    expect(backoffDelay(50, () => 0)).toBe(15_000);
  });
});

describe("ReconnectingSocket", () => {
  beforeEach(() => {
    FakeWebSocket.made = [];
    vi.stubGlobal("WebSocket", FakeWebSocket);
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const say = (message: string): ServerMessage => ({ type: "error", code: "INTERNAL", message });

  function open(onMessage: (msg: ServerMessage) => void) {
    return new ReconnectingSocket("ws://test/room", {
      greeting: () => ({ type: "hello", name: "Asha" }),
      onMessage,
      onStatus: () => {},
    });
  }

  it("greets on every connect and reconnects after a drop", () => {
    const socket = open(() => {});
    const first = FakeWebSocket.latest();
    first.accept();
    expect(first.sent).toEqual([JSON.stringify({ type: "hello", name: "Asha" })]);
    first.close();
    vi.runOnlyPendingTimers();
    expect(FakeWebSocket.made).toHaveLength(2);
    socket.close();
  });

  it("ignores messages from a socket it has replaced", () => {
    const got: ServerMessage[] = [];
    const socket = open((m) => got.push(m));
    const first = FakeWebSocket.latest();
    first.accept();
    first.close();
    vi.runOnlyPendingTimers();
    const second = FakeWebSocket.latest();
    second.accept();
    first.receive(say("late, from the old socket"));
    second.receive(say("from the new socket"));
    expect(got).toEqual([say("from the new socket")]);
    socket.close();
  });

  it("reconnect() opens a fresh socket at once, greeting with what's true now", () => {
    let name = "Asha";
    const socket = new ReconnectingSocket("ws://test/room", {
      greeting: () => ({ type: "hello", name }),
      onMessage: () => {},
      onStatus: () => {},
    });
    const first = FakeWebSocket.latest();
    first.accept();
    name = "Asha K";
    socket.reconnect();
    expect(FakeWebSocket.made).toHaveLength(2);
    const second = FakeWebSocket.latest();
    second.accept();
    expect(second.sent).toEqual([JSON.stringify({ type: "hello", name: "Asha K" })]);
    // The old socket's close doesn't schedule yet another connection…
    vi.runOnlyPendingTimers();
    expect(FakeWebSocket.made).toHaveLength(2);
    // …and a late close of the old one doesn't stop the new one's pings.
    first.readyState = FakeWebSocket.OPEN;
    first.close();
    vi.advanceTimersByTime(25_000);
    expect(second.sent.at(-1)).toBe("ping");
    socket.close();
  });

  it("ignores text that isn't JSON, but lets a handler's own error through", () => {
    const socket = open(() => {
      throw new Error("store bug");
    });
    const ws = FakeWebSocket.latest();
    ws.accept();
    expect(() => ws.onmessage?.({ data: "not json" })).not.toThrow();
    expect(() => ws.receive(say("hi"))).toThrow("store bug");
    socket.close();
  });
});
