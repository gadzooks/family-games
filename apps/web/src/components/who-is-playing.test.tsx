// @vitest-environment happy-dom
// "Who's playing?": tap your name and type your PIN, or add yourself. A sign-in is kept on
// the device (session + name), so rooms seat you as that profile.
import type { ProfileSummary, SignInResponse } from "@fg/protocol";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { savedMe, savedName, savedSession } from "../storage";
import { WhoIsPlaying } from "./who-is-playing";

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

function server(profiles: ProfileSummary[]) {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init: RequestInit = {}) => {
      calls.push(`${init.method ?? "GET"} ${path}${init.body ? ` ${init.body}` : ""}`);
      if (path === "/api/profiles" && !init.method) return Response.json(profiles);
      const body = init.body ? JSON.parse(String(init.body)) : {};
      if (body.pin === "0000")
        return Response.json({ error: "That PIN isn't right" }, { status: 401 });
      const name = body.name ?? profiles.find((p) => path.includes(p.id))?.name;
      const out: SignInResponse = {
        session: "s1",
        me: { id: "x1", name, hidden: false, isAdmin: false },
      };
      return Response.json(out);
    }),
  );
  return calls;
}

describe("who's playing", () => {
  it("tap your name, type your PIN, and the device is signed in", async () => {
    const calls = server([{ id: "x1", name: "Ravi", needsPin: false }]);
    const onDone = vi.fn();
    render(<WhoIsPlaying onDone={onDone} onClose={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "Ravi" }));
    fireEvent.change(screen.getByLabelText("Your PIN"), { target: { value: "12a34" } });
    fireEvent.click(screen.getByRole("button", { name: "Let's play" }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(calls).toContain('POST /api/profiles/x1/sign-in {"pin":"1234"}');
    expect(savedSession()).toBe("s1");
    expect(savedMe()).toEqual({ id: "x1", name: "Ravi" });
    expect(savedName()).toBe("Ravi");
  });

  it("a wrong PIN says so and stays signed out", async () => {
    server([{ id: "x1", name: "Ravi", needsPin: false }]);
    render(<WhoIsPlaying onDone={() => {}} onClose={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "Ravi" }));
    fireEvent.change(screen.getByLabelText("Your PIN"), { target: { value: "0000" } });
    fireEvent.click(screen.getByRole("button", { name: "Let's play" }));
    expect((await screen.findByRole("alert")).textContent).toBe("That PIN isn't right");
    expect(savedSession()).toBeNull();
  });

  it("after an admin reset, it asks for a new PIN", async () => {
    server([{ id: "x1", name: "Ravi", needsPin: true }]);
    render(<WhoIsPlaying onDone={() => {}} onClose={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "Ravi" }));
    expect(screen.getByText("Hi Ravi! Pick a new PIN")).toBeTruthy();
    expect(screen.getByLabelText("New 4-digit PIN")).toBeTruthy();
  });

  it("with nobody yet, it goes straight to adding yourself", async () => {
    const calls = server([]);
    const onDone = vi.fn();
    render(<WhoIsPlaying onDone={onDone} onClose={() => {}} />);
    fireEvent.change(await screen.findByLabelText("Your name"), { target: { value: " Amma " } });
    fireEvent.change(screen.getByLabelText("New 4-digit PIN"), { target: { value: "12" } });
    fireEvent.click(screen.getByRole("button", { name: "Add me" }));
    expect((await screen.findByRole("alert")).textContent).toBe("A PIN is 4 digits");
    fireEvent.change(screen.getByLabelText("New 4-digit PIN"), { target: { value: "1234" } });
    fireEvent.click(screen.getByRole("button", { name: "Add me" }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(calls).toContain('POST /api/profiles {"name":"Amma","pin":"1234"}');
  });
});
