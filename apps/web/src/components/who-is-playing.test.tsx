// @vitest-environment happy-dom
// "Who's playing?": tap your name and type your PIN, or add yourself. A sign-in is kept on
// the device (session + name), so rooms seat you as that profile.
import type { ProfileSummary, SignInResponse } from "@fg/protocol";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { savedMe, savedName, savedSession, saveToken } from "../storage";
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

  it("after an admin reset, you choose a new PIN and type it twice", async () => {
    const calls = server([{ id: "x1", name: "Ravi", needsPin: true }]);
    const onDone = vi.fn();
    render(<WhoIsPlaying onDone={onDone} onClose={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "Ravi" }));
    expect(screen.getByText("Hi Ravi! Choose a new PIN")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("New 4-digit PIN"), { target: { value: "4321" } });
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.change(screen.getByLabelText("Type your PIN again"), { target: { value: "4321" } });
    fireEvent.click(screen.getByRole("button", { name: "Let's play" }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(calls).toContain('POST /api/profiles/x1/sign-in {"pin":"4321"}');
  });

  it("with nobody yet, it goes straight to adding yourself: name, then a PIN typed twice", async () => {
    const calls = server([]);
    const onDone = vi.fn();
    render(<WhoIsPlaying onDone={onDone} onClose={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "Next" }));
    expect(screen.getByRole("alert").textContent).toBe("Type your name");
    fireEvent.change(screen.getByLabelText("Your name"), { target: { value: " Amma " } });
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("Choose a 4-digit PIN")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("New 4-digit PIN"), { target: { value: "12" } });
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByRole("alert").textContent).toBe("A PIN is 4 digits");
    fireEvent.change(screen.getByLabelText("New 4-digit PIN"), { target: { value: "1234" } });
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.change(screen.getByLabelText("Type your PIN again"), { target: { value: "1234" } });
    fireEvent.click(screen.getByRole("button", { name: "Add me" }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(calls).toContain('POST /api/profiles {"name":"Amma","pin":"1234","guestTokens":[]}');
  });

  it("PINs that don't match go back to choosing one, and nothing is saved", async () => {
    const calls = server([{ id: "x1", name: "Ravi", needsPin: false }]);
    render(<WhoIsPlaying onDone={() => {}} onClose={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "+ Add me" }));
    fireEvent.change(screen.getByLabelText("Your name"), { target: { value: "Amma" } });
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.change(screen.getByLabelText("New 4-digit PIN"), { target: { value: "1234" } });
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.change(screen.getByLabelText("Type your PIN again"), { target: { value: "1243" } });
    fireEvent.click(screen.getByRole("button", { name: "Add me" }));
    expect(screen.getByRole("alert").textContent).toBe("Those PINs don't match. Choose one again.");
    expect(screen.getByLabelText<HTMLInputElement>("New 4-digit PIN").value).toBe("");
    expect(calls.filter((c) => c.startsWith("POST"))).toEqual([]);
  });

  it("a guest's name is filled in, and opening on 'add' still reaches the list", async () => {
    // Asha has a guest seat in a room: its games come along to her new profile.
    saveToken("KQRT", "asha-seat-token");
    const calls = server([{ id: "x1", name: "Ravi", needsPin: false }]);
    const onDone = vi.fn();
    render(<WhoIsPlaying name=" Asha " adding onDone={onDone} onClose={() => {}} />);
    expect(screen.getByText("Add me to the family")).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>("Your name").value).toBe("Asha");
    await screen.findByRole("button", { name: "Back" }); // Next waits for the family list
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.change(screen.getByLabelText("New 4-digit PIN"), { target: { value: "1234" } });
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.change(screen.getByLabelText("Type your PIN again"), { target: { value: "1234" } });
    fireEvent.click(screen.getByRole("button", { name: "Add me" }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(calls).toContain(
      'POST /api/profiles {"name":"Asha","pin":"1234","guestTokens":["asha-seat-token"]}',
    );
  });

  it("on a shared phone, the guest games can be left behind", async () => {
    saveToken("KQRT", "someone-elses-seat");
    const calls = server([]);
    const onDone = vi.fn();
    render(<WhoIsPlaying name="Dadi" adding onDone={onDone} onClose={() => {}} />);
    await waitFor(() =>
      expect(screen.getByRole<HTMLButtonElement>("button", { name: "Next" }).disabled).toBe(false),
    );
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.change(screen.getByLabelText("New 4-digit PIN"), { target: { value: "1234" } });
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.change(screen.getByLabelText("Type your PIN again"), { target: { value: "1234" } });
    const box = screen.getByRole<HTMLInputElement>("checkbox", {
      name: "Add the games I played on this phone as a guest",
    });
    expect(box.checked).toBe(true);
    fireEvent.click(box);
    fireEvent.click(screen.getByRole("button", { name: "Add me" }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(calls).toContain('POST /api/profiles {"name":"Dadi","pin":"1234","guestTokens":[]}');
  });

  it("a taken name offers to sign in as that person, or to change it", async () => {
    const calls = server([{ id: "x1", name: "Ravi", needsPin: false }]);
    render(<WhoIsPlaying name="ravi" adding onDone={() => {}} onClose={() => {}} />);
    await screen.findByRole("button", { name: "Back" }); // the family list has loaded
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText(/There's already a Ravi/)).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Next" }).disabled).toBe(true);
    // A new name clears it…
    fireEvent.change(screen.getByLabelText("Your name"), { target: { value: "Ravi K" } });
    expect(screen.queryByText(/There's already/)).toBeNull();
    // …or "That's me" goes to Ravi's PIN.
    fireEvent.change(screen.getByLabelText("Your name"), { target: { value: "Ravi" } });
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.click(screen.getByRole("button", { name: "That's me: sign in" }));
    expect(screen.getByText("Hi Ravi!")).toBeTruthy();
    expect(calls.filter((c) => c.startsWith("POST"))).toEqual([]);
  });

  it("a name taken since the list loaded: the server's refusal offers to sign in", async () => {
    let family: ProfileSummary[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_path: string, init: RequestInit = {}) => {
        if (!init.method) return Response.json(family);
        family = [{ id: "x1", name: "Asha", needsPin: false }];
        return Response.json({ error: "There's already a Asha" }, { status: 409 });
      }),
    );
    render(<WhoIsPlaying name="Asha" adding onDone={() => {}} onClose={() => {}} />);
    await waitFor(() =>
      expect(screen.getByRole<HTMLButtonElement>("button", { name: "Next" }).disabled).toBe(false),
    );
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.change(screen.getByLabelText("New 4-digit PIN"), { target: { value: "1234" } });
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.change(screen.getByLabelText("Type your PIN again"), { target: { value: "1234" } });
    fireEvent.click(screen.getByRole("button", { name: "Add me" }));
    fireEvent.click(await screen.findByRole("button", { name: "That's me: sign in" }));
    expect(screen.getByText("Hi Asha!")).toBeTruthy();
  });

  it("Back steps back one at a time", async () => {
    server([{ id: "x1", name: "Ravi", needsPin: false }]);
    render(<WhoIsPlaying onDone={() => {}} onClose={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "+ Add me" }));
    fireEvent.change(screen.getByLabelText("Your name"), { target: { value: "Amma" } });
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.change(screen.getByLabelText("New 4-digit PIN"), { target: { value: "1234" } });
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByText("Choose a 4-digit PIN")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByLabelText<HTMLInputElement>("Your name").value).toBe("Amma");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByText("Who's playing?")).toBeTruthy();
  });
});
