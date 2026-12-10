// End-to-end, per game, through the real Worker and Durable Object over WebSockets: what the
// browser tests used to check by driving several phones, minus the browser. Full games are
// played in room.test.ts; here we check what only the deployed shape can show — every
// socket gets its own view at the same seq, secrets stay secret, watchers, reconnects, and
// computers moving on their own from the DO alarm.
import type { StateMessage } from "@fg/protocol";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client, createRoom, playOneMove, startWorker, type TestWorker } from "./client";

let worker: TestWorker;
let base: URL;

beforeAll(async () => {
  // Fast computers move at once (the alarm is set for "now").
  worker = await startWorker({ BOT_PACE: "0" });
  base = worker.base;
}, 60_000);

afterAll(async () => {
  await worker?.dispose();
});

interface Case {
  gameId: string;
  /** People at the table for the multi-phone checks. */
  seats: number;
  /** Everyone sees the same thing (so watchers are allowed). */
  open: boolean;
}

const CASES: Case[] = [
  { gameId: "qwixx", seats: 2, open: true },
  { gameId: "badamsaat", seats: 3, open: false },
  { gameId: "fivethreetwo", seats: 3, open: false },
  { gameId: "mendicot", seats: 4, open: false },
  { gameId: "saripat", seats: 2, open: true },
  { gameId: "connectfive", seats: 2, open: false },
];

const NAMES = ["Asha", "Ravi", "Kiran", "Dev"];

/** `seats` people join a fresh room; Asha (first) is host and starts `gameId`. */
async function table(gameId: string, seats: number) {
  const code = await createRoom(base);
  const people = [];
  for (const name of NAMES.slice(0, seats)) people.push(await Client.join(base, code, name));
  const [host] = people;
  host?.client.send({ type: "start", gameId });
  const started = await Promise.all(
    people.map((p) => p.client.state((s) => s.room.status === "playing")),
  );
  return { code, people, started };
}

describe.each(CASES)("$gameId over WebSockets", ({ gameId, seats, open }) => {
  it("every phone gets the same room at the same seq, and only its own secrets", async () => {
    const { people, started } = await table(gameId, seats);
    const [first] = started as [StateMessage];
    for (const s of started) {
      expect(s.gameId).toBe(gameId);
      expect(s.seq).toBe(first.seq);
      expect(s.room).toEqual(first.room);
      expect(s.activePlayers).toEqual(first.activePlayers);
      expect(s.gamePlayers).toHaveLength(seats);
    }
    if (open) {
      for (const s of started) expect(s.view).toEqual(first.view);
    } else {
      // Each socket gets its own view (its own hand), never someone else's.
      for (const [i, s] of started.entries()) {
        expect((s.view as { me?: string }).me).toBe(people[i]?.welcome.playerId);
        for (const other of started.slice(i + 1)) expect(other.view).not.toEqual(s.view);
      }
    }
    // Seat tokens never travel to anyone else.
    const wire = JSON.stringify(started);
    for (const p of people) expect(wire).not.toContain(p.welcome.token);
    await Promise.all(people.map((p) => p.client.close()));
  });

  it(open ? "a latecomer watches the game" : "a latecomer can't watch secret hands", async () => {
    const { code, people } = await table(gameId, seats);
    const late = await Client.connect(base, code);
    late.send({ type: "hello", name: "Eve" });
    if (open) {
      expect((await late.welcome()).role).toBe("spectator");
      expect((await late.state()).view).toBeDefined();
    } else {
      await late.error("NO_SPECTATORS");
    }
    await Promise.all([...people.map((p) => p.client.close()), late.close()]);
  });

  it("a phone that drops reclaims its seat and gets the current state", async () => {
    const { code, people, started } = await table(gameId, seats);
    const [host, guest] = people as [(typeof people)[0], (typeof people)[0]];
    await guest.client.close();
    await host.client.state(
      (s) => s.room.players.find((p) => p.id === guest.welcome.playerId)?.connected === false,
    );
    const back = await Client.join(base, code, "Ravi", { token: guest.welcome.token });
    expect(back.welcome.playerId).toBe(guest.welcome.playerId);
    const resumed = await back.client.state();
    expect(resumed.room.status).toBe("playing");
    expect(resumed.seq).toBeGreaterThan((started[0] as StateMessage).seq);
    expect(resumed.view).toEqual(started[1]?.view); // nothing has moved since the start
    await Promise.all([host.client.close(), back.client.close()]);
  });
});

/**
 * One person and computers, with fast computers on: the person makes whatever move their
 * view allows and the computers answer by themselves from the Durable Object's alarm.
 * Card games play through their first round; dice games through a stretch of turns.
 */
describe.each([
  { gameId: "qwixx", seats: 3, done: (s: StateMessage, start: number) => s.seq >= start + 20 },
  { gameId: "saripat", seats: 4, done: (s: StateMessage, start: number) => s.seq >= start + 20 },
  { gameId: "badamsaat", seats: 3, done: roundOver },
  { gameId: "fivethreetwo", seats: 3, done: roundOver },
  { gameId: "mendicot", seats: 4, done: roundOver },
])("$gameId with computers", ({ gameId, seats, done }) => {
  it("plays on by itself between the person's moves", async () => {
    const code = await createRoom(base);
    const { client: asha, welcome } = await Client.join(base, code, "Asha");
    const me = welcome.playerId;
    asha.send({ type: "setPace", fast: true });
    for (let i = 1; i < seats; i++) asha.send({ type: "addBot" });
    await asha.state((s) => s.room.players.length === seats);
    asha.send({ type: "start", gameId });
    const start = (await asha.state((s) => s.room.status === "playing")).seq;

    let botMoves = 0;
    for (
      let s = asha.latest() as StateMessage;
      !done(s, start);
      s = asha.latest() as StateMessage
    ) {
      if (await playOneMove(asha, me)) continue;
      // Not our move: the computers are on it. Wait for their next change.
      expect(s.activePlayers?.some((p) => p !== me)).toBe(true);
      await asha.state((n) => n.seq > s.seq, 5000);
      botMoves++;
    }
    expect(botMoves).toBeGreaterThan(0);
    await asha.close();
  }, 60_000);
});

describe("playing solo", () => {
  it("changes the computers' level mid-game and deals the round again", async () => {
    const code = await createRoom(base);
    const { client: asha } = await Client.join(base, code, "Asha");
    for (let i = 0; i < 2; i++) asha.send({ type: "addBot" });
    await asha.state((s) => s.room.players.length === 3);
    asha.send({ type: "start", gameId: "badamsaat" });
    await asha.state((s) => s.room.status === "playing");

    asha.send({ type: "setBotLevel", level: "hard" });
    const hard = await asha.state((s) => s.room.botLevel === "hard");
    expect(hard.room.status).toBe("playing");

    const hand = (s: StateMessage) => (s.view as { hand: string[]; round: number }).hand;
    const before = hand(asha.latest() as StateMessage);
    asha.send({ type: "restartRound" });
    const dealt = await asha.state(
      (s) => hand(s).length === 17 && hand(s).join() !== before.join(),
    );
    expect((dealt.view as { round: number }).round).toBe(1);
    expect(dealt.room.status).toBe("playing");
    await asha.close();
  });
});

function roundOver(s: StateMessage): boolean {
  const phase = (s.view as { phase?: string }).phase;
  return phase === "roundOver" || phase === "handOver" || phase === "over";
}
