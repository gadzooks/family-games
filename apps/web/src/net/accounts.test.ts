// @vitest-environment happy-dom
// Sending solo games finished offline to the leaderboard: what goes, what waits, and what's
// dropped. (The server's side is in apps/server/e2e/accounts.e2e.test.ts.)
import { afterEach, describe, expect, it, vi } from "vitest";
import { addPendingResult, type PendingResult, savedPendingResults, saveSignIn } from "../storage";
import { createProfile, uploadResults } from "./accounts";

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

const game = (clientId: string, profileId: string | null = "p-asha"): PendingResult => ({
  clientId,
  profileId,
  gameId: "qwixx",
  finishedAt: 1_700_000_000_000,
  bots: 2,
  botLevel: "easy",
  won: true,
  score: 41,
});

/** The server answers each upload with the next status; a thrown error is no network. */
function server(...answers: (number | Error)[]) {
  const fetch = vi.fn(async (_path: string, _init?: RequestInit) => {
    const next = answers.shift() ?? 204;
    if (next instanceof Error) throw next;
    return new Response(next === 204 ? null : JSON.stringify({ error: "no" }), { status: next });
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

const ids = () => savedPendingResults().map((r) => r.clientId);

describe("uploading offline results", () => {
  it("sends the signed-in person's games, as theirs, and drops each one the server saves", async () => {
    saveSignIn("s1", { id: "p-asha", name: "Asha" });
    addPendingResult(game("g1"));
    addPendingResult(game("g2"));
    const fetch = server(204, 204);
    await uploadResults();
    expect(fetch).toHaveBeenCalledTimes(2);
    const [path, init] = fetch.mock.calls[0] ?? [];
    expect(path).toBe("/api/results");
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer s1");
    // The session says whose it is: the profile isn't sent.
    expect(JSON.parse(String(init?.body))).toEqual({ ...game("g1"), profileId: undefined });
    expect(ids()).toEqual([]);
  });

  it("keeps what it couldn't send for next time, but drops what the server refuses", async () => {
    saveSignIn("s1", { id: "p-asha", name: "Asha" });
    for (const id of ["refused", "offline", "later"]) addPendingResult(game(id));
    server(400, new TypeError("offline"));
    await uploadResults();
    expect(ids()).toEqual(["offline", "later"]);
    server(500);
    await uploadResults();
    expect(ids()).toEqual(["offline", "later"]);
    server(204, 204);
    await uploadResults();
    expect(ids()).toEqual([]);
  });

  it("leaves someone else's games, and everything when no one is signed in", async () => {
    addPendingResult(game("ravi's", "p-ravi"));
    const fetch = server();
    await uploadResults();
    saveSignIn("s1", { id: "p-asha", name: "Asha" });
    await uploadResults();
    expect(fetch).not.toHaveBeenCalled();
    expect(ids()).toEqual(["ravi's"]);
  });

  it("a new profile takes the guest games played on this phone, and sends them as its own", async () => {
    addPendingResult(game("guest-game", null));
    addPendingResult(game("ravi's", "p-ravi"));
    const fetch = vi.fn(async (path: string, _init?: RequestInit) =>
      path === "/api/profiles"
        ? Response.json(
            { session: "s9", me: { id: "p-new", name: "Kiran", hidden: false, isAdmin: false } },
            { status: 201 },
          )
        : new Response(null, { status: 204 }),
    );
    vi.stubGlobal("fetch", fetch);
    await createProfile("Kiran", "2468");
    await uploadResults();
    const sent = fetch.mock.calls.filter(([path]) => path === "/api/results");
    expect(sent.map(([, init]) => JSON.parse(String(init?.body)).clientId)).toEqual(["guest-game"]);
    expect(ids()).toEqual(["ravi's"]);
  });

  it("guests' games have their own limit, so they never push out a signed-in person's", () => {
    addPendingResult(game("asha's"));
    for (let i = 0; i < 60; i++) addPendingResult(game(`guest-${i}`, null));
    expect(ids()).toHaveLength(21);
    expect(ids()[0]).toBe("asha's");
    expect(ids().at(-1)).toBe("guest-59");
  });

  it("a call while one is sending goes round again, so a game queued meanwhile goes too", async () => {
    saveSignIn("s1", { id: "p-asha", name: "Asha" });
    addPendingResult(game("g1"));
    const fetch = server(204, 204);
    const first = uploadResults();
    addPendingResult(game("g2")); // a game ends while g1 is on its way
    const second = uploadResults();
    await Promise.all([first, second]);
    // Each sent once.
    expect(fetch.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).clientId)).toEqual([
      "g1",
      "g2",
    ]);
    expect(ids()).toEqual([]);
  });
});
