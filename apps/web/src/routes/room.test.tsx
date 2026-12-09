// @vitest-environment happy-dom
// The room screen around the games: the lobby, joining errors, what the host gets after a
// game, and "Play now with computers". The store is stubbed, so the room's state is set
// directly and what the screen sends is caught. (The server side is in apps/server.)
import { qwixx } from "@fg/game-qwixx";
import type { PublicPlayer, StateMessage } from "@fg/protocol";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { markRulesSeen, saveName } from "../storage";
import { useRoom } from "../store/room";
import { Table } from "../test/render-game";
import Room from "./room";

const send = vi.fn((_msg: unknown) => true);
const sent = () => send.mock.calls.map((c) => c[0] as { type: string });
const sentOf = (type: string) => sent().filter((m) => m.type === type);

const you: PublicPlayer = { id: "p1", name: "Asha", connected: true };
const guest = (n: number): PublicPlayer => ({ id: `p${n}`, name: `Guest ${n}`, connected: true });
const bot = (n: number): PublicPlayer => ({
  id: `b${n}`,
  name: `Robo ${n}`,
  connected: true,
  bot: true,
});

let seq = 0;
function roomState(players: PublicPlayer[], extra: Partial<StateMessage> = {}): StateMessage {
  return {
    type: "state",
    seq: ++seq,
    room: {
      code: "ABCD",
      hostId: "p1",
      players,
      spectators: [],
      status: "lobby",
      botLevel: "easy",
    },
    ...extra,
  };
}

/** Show the room as `me` sees `state`; `intent` is what the home page passed along. */
async function showRoom(state: StateMessage, opts: { me?: string; intent?: unknown } = {}) {
  useRoom.setState({ state, me: opts.me ?? "p1" });
  render(
    <StrictMode>
      <MemoryRouter initialEntries={[{ pathname: "/room/ABCD", state: opts.intent }]}>
        <Routes>
          <Route path="/room/:code" element={<Room />} />
        </Routes>
      </MemoryRouter>
    </StrictMode>,
  );
  // The room first checks that it exists (a fetch), then shows itself.
  await waitFor(() => expect(screen.queryByText("Finding room…")).toBeNull());
}
const setRoom = (state: StateMessage) => act(() => useRoom.setState({ state }));
const startButton = () => screen.getByRole("button", { name: "Start game" }) as HTMLButtonElement;
const addComputer = () =>
  screen.getByRole("button", { name: "🤖 Add computer" }) as HTMLButtonElement;

beforeEach(() => {
  send.mockClear();
  saveName("Asha");
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true })),
  );
  // No socket: connecting does nothing, and the socket counts as open.
  useRoom.setState({
    connect: vi.fn(),
    disconnect: vi.fn(),
    send,
    conn: "open",
    joinError: null,
    perspective: null,
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("lobby", () => {
  it("the host can't start Mendicot alone; computers fill it, then Start sends it", async () => {
    await showRoom(roomState([you]));
    fireEvent.click(document.querySelector('[data-game-panel="mendicot"]') as Element);
    expect(startButton().disabled).toBe(true);
    expect(screen.getByText("Mendicot needs 4 players online (1 now).")).toBeTruthy();

    fireEvent.click(addComputer());
    expect(sentOf("addBot")).toHaveLength(1);

    setRoom(roomState([you, bot(1), bot(2), bot(3)]));
    expect(addComputer().disabled).toBe(true); // every seat taken
    expect(startButton().disabled).toBe(false);
    fireEvent.click(startButton());
    expect(sentOf("start")).toEqual([
      expect.objectContaining({ type: "start", gameId: "mendicot" }),
    ]);
  });

  it("Connect 5 seats 2–4 or 6, so Start is off with 5", async () => {
    await showRoom(roomState([you, guest(2), guest(3), guest(4), guest(5)]));
    const panel = document.querySelector('[data-game-panel="connectfive"]') as HTMLElement;
    expect(panel.textContent).toContain("2–4 or 6p");
    fireEvent.click(panel);
    expect(startButton().disabled).toBe(true);
    setRoom(roomState([you, guest(2), guest(3), guest(4), guest(5), guest(6)]));
    expect(startButton().disabled).toBe(false);
  });

  it("house rules: only the ones for this many players, and Start sends the choices", async () => {
    await showRoom(roomState([you, guest(2)]));
    fireEvent.click(document.querySelector('[data-game-panel="saripat"]') as Element);
    const sw = (name: string) => screen.queryByRole("switch", { name });
    expect(sw("Quick start")?.getAttribute("aria-checked")).toBe("true");
    expect(sw("Partners")).toBeNull(); // needs four players
    fireEvent.click(sw("Must capture") as Element);
    expect(sw("Must capture")?.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(startButton());
    expect(sentOf("start")).toEqual([
      expect.objectContaining({
        gameId: "saripat",
        options: expect.objectContaining({ quickStart: true, mustCapture: true }),
      }),
    ]);
  });

  it("a guest waits for the host instead of getting the game list", async () => {
    await showRoom(roomState([you, guest(2)]), { me: "p2" });
    expect(screen.getByText("Waiting for Asha to start a game…")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Start game" })).toBeNull();
  });

  it("a refused join says why, with a way home", async () => {
    useRoom.setState({ joinError: "That game has started; hands are secret." });
    await showRoom(roomState([you]));
    expect(screen.getByText("Can't join right now")).toBeTruthy();
    expect(screen.getByText("That game has started; hands are secret.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Back home" })).toBeTruthy();
  });
});

/** A 2-player Qwixx (Asha and Ravi) as it stands after `table`, watched by Kiran if `watcher`. */
function qwixxState(table: Table, over: boolean, watcher = false): StateMessage {
  const ravi = { ...guest(2), name: "Ravi" };
  const base = roomState([you, ravi], {
    gameId: "qwixx",
    gamePlayers: ["p1", "p2"],
    view: table.view("p1"),
    activePlayers: over ? [] : table.active(),
    ...(over ? { result: { over: true } } : {}),
  });
  const spectators = watcher ? [{ ...guest(3), name: "Kiran" }] : [];
  return { ...base, room: { ...base.room, spectators, status: over ? "over" : "playing" } };
}
const qwixxTable = () => new Table(qwixx, ["p1", "p2"], 2);
const finished = (watcher = false) =>
  qwixxState(
    qwixxTable().playUntil((t) => (t.view("p1") as { phase: string }).phase === "over"),
    true,
    watcher,
  );

describe("watching and view-as", () => {
  beforeEach(() => markRulesSeen("qwixx"));

  it("a player can look at another's sheet read-only, then go back", async () => {
    await showRoom(qwixxState(qwixxTable().act("p1", { type: "roll" }), false));
    expect(screen.queryByText(/Read-only/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Ravi/ }));
    expect(document.querySelector("[data-viewing]")?.textContent).toContain("viewing as Ravi");
    expect(screen.getByText("Ravi's sheet")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back to my sheet" }));
    expect(document.querySelector("[data-viewing]")).toBeNull();
    expect(screen.getByText("Your sheet")).toBeTruthy();
  });

  it("a watcher sees the game but can't act, and can take a seat once it's over", async () => {
    await showRoom(qwixxState(qwixxTable(), false, true), { me: "p3" });
    expect(document.querySelector("[data-viewing]")?.textContent).toMatch(/^👀 Spectating/);
    // They see Asha's screen (her roll), with nothing they can press.
    const roll = screen.getByRole("button", { name: /Roll the dice/ }) as HTMLButtonElement;
    expect(roll.disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Take a seat" })).toBeNull();

    setRoom(finished(true));
    fireEvent.click(screen.getByRole("button", { name: "Take a seat" }));
    expect(sentOf("sit")).toHaveLength(1);
    expect(screen.getByText("Waiting for Asha to start the next game…")).toBeTruthy();
  });
});

describe("after a game", () => {
  it("the host gets Play again at the top, which asks for a rematch", async () => {
    markRulesSeen("qwixx");
    await showRoom(finished());
    const [top] = screen.getAllByRole("button", { name: "Play again" });
    fireEvent.click(top as Element);
    expect(sentOf("rematch")).toHaveLength(1);
  });

  it("tapping another game asks Start it? before starting", async () => {
    markRulesSeen("qwixx");
    await showRoom(finished());
    fireEvent.click(document.querySelector('[data-game-panel="saripat"]') as Element);
    const dialog = screen.getByRole("dialog", { name: "Start Saripat" });
    expect(dialog.textContent).toContain("Start Saripat?");
    expect(sentOf("start")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(sentOf("start")).toEqual([expect.objectContaining({ gameId: "saripat" })]);
  });
});

describe("Play now with computers", () => {
  it("seats exactly enough computers once, then starts once they're in", async () => {
    const intent = { gameId: "mendicot", solo: true };
    await showRoom(roomState([you]), { intent });
    expect(sentOf("addBot")).toHaveLength(3); // you + 3 = a table of 4
    // The bots arrive one state at a time; none of those states may add more.
    setRoom(roomState([you, bot(1)]));
    setRoom(roomState([you, bot(1), bot(2)]));
    expect(sentOf("addBot")).toHaveLength(3);
    expect(sentOf("start")).toHaveLength(0);
    setRoom(roomState([you, bot(1), bot(2), bot(3)]));
    expect(sentOf("addBot")).toHaveLength(3);
    expect(sentOf("start")).toEqual([expect.objectContaining({ gameId: "mendicot" })]);
  });
});
