// @vitest-environment happy-dom
// The scores page: the leaderboard per game and opponent type, your private-scores switch,
// and the admin's PIN resets. The server is a stubbed fetch.
import type { LeaderboardResponse, Me, ProfileSummary } from "@fg/protocol";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { saveSignIn } from "../storage";
import Scores, { winRate } from "./scores";

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

const ravi: Me = { id: "r1", name: "Ravi", hidden: false, isAdmin: false };
const amma: Me = { id: "a1", name: "Amma", hidden: false, isAdmin: true };

/** A fake server; returns every request it got as "METHOD path body". */
function server(me: Me | null, profiles: ProfileSummary[] = []) {
  const calls: string[] = [];
  let hidden = me?.hidden ?? false;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init: RequestInit = {}) => {
      const method = init.method ?? "GET";
      calls.push(`${method} ${path}${init.body ? ` ${init.body}` : ""}`);
      const ok = (body: unknown, status = 200) =>
        new Response(status === 204 ? null : JSON.stringify(body), { status });
      if (path === "/api/me" && method === "GET") return me ? ok({ ...me, hidden }) : ok({}, 401);
      if (path === "/api/me" && method === "PATCH") {
        hidden = JSON.parse(String(init.body)).hidden;
        return ok({ ...me, hidden });
      }
      if (path === "/api/profiles") return ok(profiles);
      if (path.endsWith("/reset-pin")) return ok(null, 204);
      if (path.startsWith("/api/leaderboard")) {
        const q = new URLSearchParams(path.split("?")[1]);
        const body: LeaderboardResponse = {
          game: q.get("game"),
          vs: q.get("vs") as "family",
          rows: [
            { profileId: "a1", name: "Amma", played: 4, wins: 3, streak: 3, best: 3 },
            {
              profileId: "r1",
              name: "Ravi",
              played: 3,
              wins: 1,
              streak: 0,
              best: 1,
              ...(hidden ? { hidden: true as const } : {}),
            },
          ],
        };
        return ok(body);
      }
      return ok({ error: "?" }, 404);
    }),
  );
  return calls;
}

const show = () =>
  render(
    <MemoryRouter>
      <Scores />
    </MemoryRouter>,
  );

describe("scores page", () => {
  it("rounds win rates and shows a dash before any games", () => {
    expect(winRate(1, 3)).toBe("33%");
    expect(winRate(0, 0)).toBe("—");
  });

  it("lists everyone with wins, games and win %, for all games with family first", async () => {
    const calls = server(null);
    show();
    expect(await screen.findByText("75%")).toBeTruthy();
    expect(calls).toContain("GET /api/leaderboard?vs=family");
    // Amma is on a run of three; Ravi, on none, gets no flame.
    expect(screen.getByTitle("3 wins in a row (best 3)").textContent).toBe("🔥3");
    expect(document.querySelector('[data-row="r1"] [title]')).toBeNull();
    // A guest has no "You" panel.
    expect(screen.queryByText("Keep my scores private")).toBeNull();
  });

  it("switching game and opponents asks for that board", async () => {
    const calls = server(null);
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Qwixx" }));
    fireEvent.click(screen.getByRole("radio", { name: "Vs computers" }));
    await waitFor(() => expect(calls).toContain("GET /api/leaderboard?vs=computers&game=qwixx"));
  });

  it("signed in, you can make your scores private and see they're only yours", async () => {
    saveSignIn("s-ravi", ravi);
    const calls = server(ravi);
    show();
    const box = (await screen.findByRole("checkbox")) as HTMLInputElement;
    expect(box.checked).toBe(false);
    fireEvent.click(box);
    await screen.findByText("🔒 only you");
    expect(calls).toContain('PATCH /api/me {"hidden":true}');
    // No admin section for anyone else.
    expect(screen.queryByText("Family (admin)")).toBeNull();
  });

  it("the admin resets a PIN with two taps", async () => {
    saveSignIn("s-amma", amma);
    const calls = server(amma, [
      { id: "a1", name: "Amma", needsPin: false },
      { id: "r1", name: "Ravi", needsPin: false },
    ]);
    show();
    const reset = await screen.findByRole("button", { name: "Reset PIN" });
    fireEvent.click(reset);
    expect(calls.some((c) => c.includes("reset-pin"))).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Sure? Reset" }));
    await screen.findByText("Ravi picks a new PIN next time they sign in.");
    expect(calls).toContain("POST /api/profiles/r1/reset-pin");
  });
});
