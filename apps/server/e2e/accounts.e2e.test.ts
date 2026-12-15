// End-to-end: family profiles, PINs and the leaderboard, against the real Worker with a
// local (in-memory) D1 database. A tic-tac-toe game played over WebSockets by a signed-in
// player shows up on the leaderboard; guests and hidden profiles behave as promised.
import type { LeaderboardResponse, Me, ProfileSummary, SignInResponse } from "@fg/protocol";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client, createRoom, startWorker, type TestWorker } from "./client";

let worker: TestWorker;
let base: URL;

beforeAll(async () => {
  worker = await startWorker();
  base = worker.base;
}, 60_000);

afterAll(async () => {
  await worker?.dispose();
});

async function api(path: string, init: RequestInit & { session?: string } = {}) {
  const { session, ...rest } = init;
  const headers = new Headers(rest.headers);
  if (session) headers.set("Authorization", `Bearer ${session}`);
  if (rest.body) headers.set("Content-Type", "application/json");
  return fetch(new URL(path, base), { ...rest, headers });
}
const post = (path: string, body: unknown, session?: string) =>
  api(path, { method: "POST", body: JSON.stringify(body), ...(session ? { session } : {}) });

async function addProfile(name: string, pin: string): Promise<SignInResponse> {
  const res = await post("/api/profiles", { name, pin });
  expect(res.status).toBe(201);
  return (await res.json()) as SignInResponse;
}

async function addProfileWith(name: string, pin: string, guestTokens: string[]) {
  const res = await post("/api/profiles", { name, pin, guestTokens });
  expect(res.status).toBe(201);
  return (await res.json()) as SignInResponse;
}

async function board(session?: string, query = "?game=tictactoe"): Promise<LeaderboardResponse> {
  const res = await api(`/api/leaderboard${query}`, session ? { session } : {});
  expect(res.status).toBe(200);
  return (await res.json()) as LeaderboardResponse;
}

/** Results are saved just after the final state goes out, so give them a moment. */
async function boardUntil(pred: (b: LeaderboardResponse) => boolean, session?: string) {
  for (let i = 0; i < 50; i++) {
    const b = await board(session);
    if (pred(b)) return b;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("The leaderboard never caught up");
}

describe("family profiles", () => {
  let admin: SignInResponse;
  let ravi: SignInResponse;

  it("the first profile is the admin; names are unique (any case)", async () => {
    admin = await addProfile("Amma", "1234");
    ravi = await addProfile("Ravi", "4321");
    expect(admin.me.isAdmin).toBe(true);
    expect(ravi.me.isAdmin).toBe(false);
    expect((await post("/api/profiles", { name: "ravi", pin: "0000" })).status).toBe(409);
    expect((await post("/api/profiles", { name: "Kid", pin: "12" })).status).toBe(400);
    const list = (await (await api("/api/profiles")).json()) as ProfileSummary[];
    expect(list.map((p) => p.name)).toEqual(["Amma", "Ravi"]);
    expect(JSON.stringify(list)).not.toContain("pin_hash");
  });

  it("signs in with the right PIN only, and knows who a session is", async () => {
    expect((await post(`/api/profiles/${ravi.me.id}/sign-in`, { pin: "0000" })).status).toBe(401);
    const res = await post(`/api/profiles/${ravi.me.id}/sign-in`, { pin: "4321" });
    expect(res.status).toBe(200);
    const { session } = (await res.json()) as SignInResponse;
    const me = (await (await api("/api/me", { session })).json()) as Me;
    expect(me.name).toBe("Ravi");
    expect((await api("/api/me")).status).toBe(401);
  });

  it("only the admin resets a PIN; the next sign-in sets the new one", async () => {
    const path = `/api/profiles/${ravi.me.id}/reset-pin`;
    expect((await post(path, {}, ravi.session)).status).toBe(403);
    expect((await post(path, {}, admin.session)).status).toBe(204);
    // Ravi's devices are signed out, and the picker shows the PIN needs setting.
    expect((await api("/api/me", { session: ravi.session })).status).toBe(401);
    const list = (await (await api("/api/profiles")).json()) as ProfileSummary[];
    expect(list.find((p) => p.id === ravi.me.id)?.needsPin).toBe(true);
    const res = await post(`/api/profiles/${ravi.me.id}/sign-in`, { pin: "9999" });
    ravi = (await res.json()) as SignInResponse;
    expect((await post(`/api/profiles/${ravi.me.id}/sign-in`, { pin: "4321" })).status).toBe(401);
  });

  it("a signed-in player's finished game reaches the leaderboard; a guest's doesn't", async () => {
    const code = await createRoom(base);
    // Ravi signs in under a different typed name: the profile's name wins.
    const x = await Client.join(base, code, "whoever", { session: ravi.session });
    const o = await Client.join(base, code, "Guest");
    await x.client.state((s) => s.room.players.length === 2);
    expect(x.client.latest()?.room.players.map((p) => p.name)).toEqual(["Ravi", "Guest"]);
    x.client.send({ type: "start", gameId: "tictactoe" });
    const X = x.welcome.playerId;
    const O = o.welcome.playerId;
    for (const [c, cell] of [
      [x, 0],
      [o, 3],
      [x, 1],
      [o, 4],
      [x, 2],
    ] as const) {
      const me = c === x ? X : O;
      await c.client.state((s) => s.activePlayers?.includes(me) ?? false);
      c.client.send({ type: "action", action: { type: "place", cell } });
    }
    await x.client.state((s) => s.result?.over === true);
    const b = await boardUntil((b) => b.rows.length > 0);
    expect(b.rows).toEqual([
      { profileId: ravi.me.id, name: "Ravi", played: 1, wins: 1, streak: 1, best: 1 },
    ]);
    // Not a game against computers, and the all-games board counts it too.
    expect((await board(undefined, "?vs=computers")).rows).toEqual([]);
    expect((await board(undefined, "")).rows).toHaveLength(1);
    await x.client.close();
    await o.client.close();
  });

  it("hidden scores leave everyone else's leaderboard but not your own", async () => {
    const res = await api("/api/me", {
      method: "PATCH",
      body: JSON.stringify({ hidden: true }),
      session: ravi.session,
    });
    expect(((await res.json()) as Me).hidden).toBe(true);
    expect((await board()).rows).toEqual([]);
    expect((await board(admin.session)).rows).toEqual([]);
    expect((await board(ravi.session)).rows).toEqual([
      { profileId: ravi.me.id, name: "Ravi", played: 1, wins: 1, streak: 1, best: 1, hidden: true },
    ]);
  });

  it("a guest who signs up mid-game keeps their seat, and that game counts", async () => {
    const code = await createRoom(base);
    const x = await Client.join(base, code, "Amma");
    const o = await Client.join(base, code, "Guest");
    await x.client.state((s) => s.room.players.length === 2);
    x.client.send({ type: "start", gameId: "tictactoe" });
    const X = x.welcome.playerId;
    const O = o.welcome.playerId;
    await x.client.state((s) => s.activePlayers?.includes(X) ?? false);
    x.client.send({ type: "action", action: { type: "place", cell: 0 } });
    // Amma signs in (as the phone does after "Save my scores"): a fresh socket, same token.
    await x.client.close();
    const again = await Client.join(base, code, "Amma", {
      token: x.welcome.token,
      session: admin.session,
    });
    expect(again.welcome.playerId).toBe(X);
    expect(again.welcome.role).toBe("player");
    for (const [c, me, cell] of [
      [o, O, 3],
      [again, X, 1],
      [o, O, 4],
      [again, X, 2],
    ] as const) {
      await c.client.state((s) => s.activePlayers?.includes(me) ?? false);
      c.client.send({ type: "action", action: { type: "place", cell } });
    }
    await again.client.state((s) => s.result?.over === true);
    const b = await boardUntil((b) => b.rows.some((r) => r.profileId === admin.me.id));
    expect(b.rows.find((r) => r.profileId === admin.me.id)).toMatchObject({ played: 1, wins: 1 });
    await again.client.close();
    await o.client.close();
  });

  it("a solo game played offline is uploaded once, as the session's own", async () => {
    const result = {
      clientId: "phone-game-0001",
      gameId: "qwixx",
      finishedAt: Date.now() - 60_000,
      bots: 2,
      botLevel: "easy",
      won: true,
      score: 41,
    };
    const vsComputers = "?game=qwixx&vs=computers";
    expect((await post("/api/results", result)).status).toBe(401);
    expect((await post("/api/results", result, admin.session)).status).toBe(204);
    // Sent again (the phone never heard back): nothing new.
    expect((await post("/api/results", result, admin.session)).status).toBe(204);
    expect((await board(admin.session, vsComputers)).rows).toEqual([
      { profileId: admin.me.id, name: "Amma", played: 1, wins: 1, streak: 1, best: 1 },
    ]);
    for (const refused of [
      { gameId: "chess" }, // not a game here
      { gameId: "tictactoe", bots: 1 }, // no computers for it
      { bots: 5 }, // Qwixx seats at most five
      { bots: 0 }, // offline means against computers
      { finishedAt: Date.now() - 400 * 86_400_000 }, // over a year ago
      { botLevel: "genius" },
    ]) {
      const res = await post(
        "/api/results",
        { ...result, clientId: "phone-game-0002", ...refused },
        admin.session,
      );
      expect(res.status, JSON.stringify(refused)).toBe(400);
    }
    expect((await board(admin.session, vsComputers)).rows[0]?.played).toBe(1);
    // A phone whose clock runs fast still counts (as ending now).
    const fast = { ...result, clientId: "phone-game-0003", finishedAt: Date.now() + 3_600_000 };
    expect((await post("/api/results", fast, admin.session)).status).toBe(204);
    // Two wins against the computers: a streak of two.
    expect((await board(admin.session, vsComputers)).rows[0]).toMatchObject({
      played: 2,
      streak: 2,
      best: 2,
    });
  });

  it("games played as a guest join the profile made later on that phone", async () => {
    const code = await createRoom(base);
    const x = await Client.join(base, code, "Amma", { session: admin.session });
    const o = await Client.join(base, code, "Kiran"); // a guest, who wins
    await x.client.state((s) => s.room.players.length === 2);
    x.client.send({ type: "start", gameId: "tictactoe" });
    const X = x.welcome.playerId;
    const O = o.welcome.playerId;
    for (const [c, cell] of [
      [x, 0],
      [o, 3],
      [x, 1],
      [o, 4],
      [x, 8],
      [o, 5],
    ] as const) {
      const me = c === x ? X : O;
      await c.client.state((s) => s.activePlayers?.includes(me) ?? false);
      c.client.send({ type: "action", action: { type: "place", cell } });
    }
    await x.client.state((s) => s.result?.over === true);
    // Amma's row and Kiran's guest row are saved together: once hers shows, his is kept.
    await boardUntil((b) => b.rows.some((r) => r.profileId === admin.me.id && r.played === 2));
    expect((await board()).rows.map((r) => r.name)).not.toContain("Kiran");

    const kiran = await addProfileWith("Kiran", "2468", [o.welcome.token, "someone-elses-token"]);
    expect((await board()).rows.find((r) => r.profileId === kiran.me.id)).toEqual({
      profileId: kiran.me.id,
      name: "Kiran",
      played: 1,
      wins: 1,
      streak: 1,
      best: 1,
    });
    // Amma won her first game here and lost this one: her streak is over, her best stays.
    expect((await board()).rows.find((r) => r.profileId === admin.me.id)).toMatchObject({
      played: 2,
      wins: 1,
      streak: 0,
      best: 1,
    });
    // Claimed once: the same token on another new profile brings nothing.
    const again = await addProfileWith("Kiran Two", "1357", [o.welcome.token]);
    expect((await board()).rows.some((r) => r.profileId === again.me.id)).toBe(false);
    await x.client.close();
    await o.client.close();
  });

  it("a guest seat that signs in afterwards claims its own guest games", async () => {
    const code = await createRoom(base);
    const x = await Client.join(base, code, "Gita"); // a guest, who wins
    const o = await Client.join(base, code, "Guest two");
    await x.client.state((s) => s.room.players.length === 2);
    x.client.send({ type: "start", gameId: "tictactoe" });
    for (const [c, cell] of [
      [x, 0],
      [o, 3],
      [x, 1],
      [o, 4],
      [x, 2],
    ] as const) {
      const me = c.welcome.playerId;
      await c.client.state((s) => s.activePlayers?.includes(me) ?? false);
      c.client.send({ type: "action", action: { type: "place", cell } });
    }
    await x.client.state((s) => s.result?.over === true);
    // A profile made without the phone's tokens (the box unticked) takes nothing...
    const gita = await addProfileWith("Gita", "8642", []);
    expect((await board()).rows.some((r) => r.profileId === gita.me.id)).toBe(false);
    // ...but signing in from that very seat takes that seat's games.
    await x.client.close();
    const again = await Client.join(base, code, "Gita", {
      token: x.welcome.token,
      session: gita.session,
    });
    const b = await boardUntil((b) => b.rows.some((r) => r.profileId === gita.me.id));
    expect(b.rows.find((r) => r.profileId === gita.me.id)).toMatchObject({ played: 1, wins: 1 });
    await again.client.close();
    await o.client.close();
  });

  it("signing out ends the session", async () => {
    expect(
      (await api("/api/me/session", { method: "DELETE", session: admin.session })).status,
    ).toBe(204);
    expect((await api("/api/me", { session: admin.session })).status).toBe(401);
  });
});
