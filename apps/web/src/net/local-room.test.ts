// @vitest-environment happy-dom
// Solo play on the phone: the room runs here, computers move on timers, and the game is
// kept in localStorage so a reload picks it up again. (The room rules themselves are
// tested in @fg/room; this is the glue that replaces the server.)
import type { ClientMessage, ServerMessage, StateMessage } from "@fg/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { savedLocalRoom, savedPendingResults, saveLocalRoom, saveSignIn } from "../storage";
import { LOCAL_ROOM, LocalRoom } from "./local-room";

type Welcome = Extract<ServerMessage, { type: "welcome" }>;

type Hello = Extract<ClientMessage, { type: "hello" }>;

/** `hello` is what each greeting says; change it before `reconnect()` to say more. */
function open(hello: Partial<Hello> = {}) {
  const got: ServerMessage[] = [];
  const room = new LocalRoom({
    greeting: () => ({ type: "hello", name: "Asha", ...hello }),
    onMessage: (m) => got.push(m),
    onStatus: () => {},
  });
  const states = () => got.filter((m): m is StateMessage => m.type === "state");
  return {
    room,
    hello,
    got,
    latest: () => states().at(-1) as StateMessage,
    welcome: () => got.find((m): m is Welcome => m.type === "welcome") as Welcome,
  };
}
/** Messages are delivered a tick later, as from a network. */
const settle = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
});

/** Asha and two computers, Qwixx started, Asha has rolled: the computers are due. */
async function qwixxRolled() {
  const t = open({});
  await settle();
  t.room.send({ type: "addBot" });
  t.room.send({ type: "addBot" });
  t.room.send({ type: "start", gameId: "qwixx" });
  await settle();
  t.room.send({ type: "action", action: { type: "roll" } });
  await settle();
  return t;
}

/**
 * Play Qwixx against two computers to the end: Asha passes everything, so her penalties
 * end it soon if the computers don't. Every message is sent; ones not her turn are refused.
 */
async function qwixxToTheEnd(t: ReturnType<typeof open>) {
  t.room.send({ type: "addBot" });
  t.room.send({ type: "addBot" });
  t.room.send({ type: "start", gameId: "qwixx" });
  await settle();
  for (let i = 0; i < 400 && t.latest().room.status !== "over"; i++) {
    for (const type of ["roll", "passWhite", "passColor"]) {
      t.room.send({ type: "action", action: { type } });
      await settle();
    }
    t.room.send({ type: "hurry" });
    await settle(5_000);
  }
  expect(t.latest().room.status).toBe("over");
}

describe("local room", () => {
  it("hello: a welcome to the room on this phone, then a snapshot, and it's saved", async () => {
    const t = open();
    expect(t.got).toEqual([]); // nothing arrives inside the constructor
    await settle();
    expect(t.welcome()).toMatchObject({ roomCode: LOCAL_ROOM, role: "player" });
    expect(t.latest().room.players.map((p) => p.name)).toEqual(["Asha"]);
    expect(t.latest().room.hostId).toBe(t.welcome().playerId);
    expect(savedLocalRoom()).toMatchObject({ code: LOCAL_ROOM });
  });

  it("computers move on their own after a think, and Space (hurry) moves them now", async () => {
    const t = await qwixxRolled();
    const me = t.welcome().playerId;
    expect(t.latest().activePlayers).toHaveLength(3);
    t.room.send({ type: "hurry" });
    await settle();
    expect(t.latest().activePlayers).toEqual([me]);

    // Next turn is a computer's: it waits without a hurry, then rolls.
    t.room.send({ type: "action", action: { type: "passWhite" } });
    t.room.send({ type: "action", action: { type: "passColor" } });
    await settle();
    expect(t.latest().activePlayers).not.toContain(me);
    const seq = t.latest().seq;
    await settle(30_000);
    expect(t.latest().seq).toBeGreaterThan(seq);
  });

  it("a refused move is an error for the player, and nothing changes", async () => {
    const t = open();
    await settle();
    const seq = t.latest().seq;
    t.room.send({ type: "action", action: { type: "roll" } });
    await settle();
    expect(t.got.at(-1)).toMatchObject({ type: "error" });
    expect(t.latest().seq).toBe(seq);
  });

  it("a reload picks the game up again, in the same seat", async () => {
    const t = await qwixxRolled();
    t.room.close();
    const again = open({ token: t.welcome().token });
    await settle();
    expect(again.welcome().playerId).toBe(t.welcome().playerId);
    expect(again.latest()).toMatchObject({ gameId: "qwixx", room: { status: "playing" } });
    // And the computers carry on where they were.
    await settle(30_000);
    expect(again.latest().activePlayers).toEqual([t.welcome().playerId]);
  });

  it("a hello without the token (React's dev double mount) is still the same person", async () => {
    const first = open();
    first.room.close(); // before its welcome (and so its token) was ever delivered
    const second = open();
    await settle();
    expect(second.latest().room.players).toHaveLength(1);
  });

  it("a finished game is queued for the leaderboard; a guest's waits for a profile", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("offline");
      }),
    );
    const guest = open();
    await settle();
    await qwixxToTheEnd(guest);
    expect(savedPendingResults()).toEqual([
      expect.objectContaining({ profileId: null, gameId: "qwixx", bots: 2 }),
    ]);
    expect(fetch).not.toHaveBeenCalled(); // nobody to send it as
    guest.room.close();

    localStorage.clear();
    saveSignIn("s1", { id: "p-asha", name: "Asha" });
    const t = open({ session: "s1" });
    await settle();
    await qwixxToTheEnd(t);
    expect(savedPendingResults()).toEqual([
      expect.objectContaining({
        profileId: "p-asha",
        gameId: "qwixx",
        bots: 2,
        botLevel: expect.any(String),
        won: expect.any(Boolean),
        score: expect.any(Number),
      }),
    ]);
    // It tried to send it at once (and will again when the network's back).
    expect(fetch).toHaveBeenCalledWith("/api/results", expect.anything());
    vi.unstubAllGlobals();
  });

  it("a saved game that can't be opened is dropped for a fresh room", async () => {
    saveLocalRoom({ code: "SOLO", players: "not a list" });
    const t = open();
    await settle();
    expect(t.latest().room.players.map((p) => p.name)).toEqual(["Asha"]);
    // A game whose saved state no longer fits its rules (its view throws).
    saveLocalRoom({
      ...(savedLocalRoom() as object),
      status: "playing",
      game: { id: "qwixx", players: [t.welcome().playerId], state: {} },
    });
    const again = open();
    await settle();
    expect(again.latest().room.status).toBe("lobby");
  });

  it("signing in mid-game makes this seat the profile's", async () => {
    const t = await qwixxRolled();
    saveSignIn("s1", { id: "pa", name: "Asha K" });
    // The store's rejoin(): greet again, now with the seat token and the session.
    Object.assign(t.hello, { token: t.welcome().token, session: "s1" });
    t.room.reconnect();
    await settle();
    expect(t.latest().room.players[0]?.name).toBe("Asha K");
    const saved = savedLocalRoom() as { players: { profileId?: string; name: string }[] };
    expect(saved.players[0]).toMatchObject({ profileId: "pa", name: "Asha K" });
  });

  it("after close, nothing more is sent or done", async () => {
    const t = await qwixxRolled();
    const count = t.got.length;
    t.room.close();
    expect(t.room.send({ type: "hurry" })).toBe(false);
    await settle(30_000);
    expect(t.got.length).toBe(count);
  });
});
