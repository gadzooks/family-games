// @vitest-environment happy-dom
// The room screen around the games: the lobby, joining errors, what the host gets after a
// game, and "Play now with computers". The store is stubbed, so the room's state is set
// directly and what the screen sends is caught. (The server side is in apps/server.)
import { qwixx } from "@fg/game-qwixx";
import type { PublicPlayer, StateMessage } from "@fg/protocol";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { StrictMode } from "react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SHEET_PLAY_MS } from "../components/play-sheet";
import { STREAK_DELAY_MS } from "../components/streak-burst";
import { shownGames } from "../games/registry";
import { soloSeats } from "../play-intent";
import {
  markRulesSeen,
  savedLocalRoom,
  savedStreak,
  saveLocalRoom,
  saveName,
  saveStreak,
} from "../storage";
import { useRoom } from "../store/room";
import { Table } from "../test/render-game";
import Room from "./room";
import { OFFLINE_OFFER_MS } from "./room/game-picker";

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
async function showRoom(
  state: StateMessage,
  opts: { me?: string; intent?: unknown; code?: string } = {},
) {
  useRoom.setState({ state, me: opts.me ?? "p1" });
  // The room first checks that it exists (a fetch), then shows itself. Let that fetch settle
  // inside act(): resolved outside it, React commits the DOM but runs the effects (store
  // subscriptions, auto-start) in a later task, and a slow machine (CI) would act too soon.
  await act(async () => {
    render(
      <StrictMode>
        <MemoryRouter
          initialEntries={[{ pathname: `/room/${opts.code ?? "ABCD"}`, state: opts.intent }]}
        >
          <Routes>
            <Route path="/room/:code" element={<Room />} />
          </Routes>
        </MemoryRouter>
      </StrictMode>,
    );
  });
  expect(screen.queryByText("Finding room…")).toBeNull();
}
const panel = (id: string) => document.querySelector(`[data-game-panel="${id}"]`) as HTMLElement;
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

  it.each(shownGames.map((g) => g.id))(
    "pointing a mouse at %s brings its picture to life, as on the home page",
    async (id) => {
      await showRoom(roomState([you]));
      const panel = document.querySelector(`[data-game-panel="${id}"]`) as HTMLElement;
      const before = panel.innerHTML;
      fireEvent.pointerEnter(panel, { pointerType: "mouse" });
      expect(panel.innerHTML).not.toBe(before);
    },
  );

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

describe("win streaks", () => {
  beforeEach(() => markRulesSeen("qwixx"));
  const playing = () => qwixxState(qwixxTable(), false);
  /** Watch a game end with these winners, then let the celebration's pause pass. */
  async function finish(winners: string[], me = "p1") {
    await showRoom(playing(), { me });
    vi.useFakeTimers();
    try {
      setRoom({ ...finished(), seq: 99, result: { over: true, winners } });
      act(() => {
        vi.advanceTimersByTime(STREAK_DELAY_MS + 50);
      });
    } finally {
      vi.useRealTimers();
    }
  }

  it("a second win in a row gets the streak card; a first win doesn't", async () => {
    await finish(["p1"]);
    expect(savedStreak()).toEqual({ count: 1, best: 1 });
    expect(document.querySelector("[data-streak]")).toBeNull();
    cleanup();
    await finish(["p1"]);
    expect(savedStreak()).toEqual({ count: 2, best: 2 });
    expect(document.querySelector("[data-streak]")?.getAttribute("data-streak")).toBe("2");
    expect(screen.getByText("On a roll")).toBeTruthy();
    // Tapping it carries on.
    fireEvent.click(screen.getByRole("button", { name: /2 wins in a row/ }));
    expect(document.querySelector("[data-streak]")).toBeNull();
  });

  it("losing ends a long run with a note; the best is kept", async () => {
    saveStreak({ count: 4, best: 4 });
    await finish(["p2"]);
    expect(savedStreak()).toEqual({ count: 0, best: 4 });
    expect(screen.getByText("🧯 Your 4-win streak is over. Best: 4")).toBeTruthy();
  });

  it("a game already over when the room opens, or only watched, doesn't count", async () => {
    await showRoom({ ...finished(), result: { over: true, winners: ["p1"] } });
    cleanup();
    await finish(["p1"], "p3");
    expect(savedStreak()).toEqual({ count: 0, best: 0 });
  });
});

describe("save my scores", () => {
  it("a guest can sign up mid-game; the name is filled in, and the room reconnects", async () => {
    const rejoin = vi.fn();
    useRoom.setState({ rejoin });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string, init: RequestInit = {}) => {
        if (path === "/api/profiles" && !init.method) return Response.json([]);
        if (path === "/api/profiles")
          return Response.json({
            session: "s1",
            me: { id: "x1", name: "Asha", hidden: false, isAdmin: false },
          });
        return { ok: true };
      }),
    );
    await showRoom(
      roomState([you, bot(1)], { room: { ...roomState([you, bot(1)]).room, status: "playing" } }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Save my scores" }));
    const sheet = screen.getByRole("dialog", { name: "Who's playing?" });
    expect(within(sheet).getByLabelText<HTMLInputElement>("Your name").value).toBe("Asha");
    // Next waits for the family list (empty here).
    await waitFor(() =>
      expect(within(sheet).getByRole<HTMLButtonElement>("button", { name: "Next" }).disabled).toBe(
        false,
      ),
    );
    fireEvent.click(within(sheet).getByRole("button", { name: "Next" }));
    fireEvent.change(within(sheet).getByLabelText("New 4-digit PIN"), {
      target: { value: "1234" },
    });
    fireEvent.click(within(sheet).getByRole("button", { name: "Next" }));
    fireEvent.change(within(sheet).getByLabelText("Type your PIN again"), {
      target: { value: "1234" },
    });
    await act(async () => {
      fireEvent.click(within(sheet).getByRole("button", { name: "Add me" }));
    });
    expect(rejoin).toHaveBeenCalledOnce();
    // Once the server's snapshot says this seat is signed in, the offer goes.
    await setRoom(
      roomState([], {
        room: { ...roomState([{ ...you, signedIn: true }, bot(1)]).room, status: "playing" },
      }),
    );
    expect(screen.queryByRole("button", { name: "Save my scores" })).toBeNull();
  });

  it("isn't offered when the server says this seat is signed in, or in the phone's own room", async () => {
    await showRoom(roomState([{ ...you, signedIn: true }]));
    expect(screen.queryByRole("button", { name: "Save my scores" })).toBeNull();
    cleanup();
    await showRoom(roomState([you]), { code: "SOLO" });
    expect(screen.queryByRole("button", { name: "Save my scores" })).toBeNull();
  });
});

describe("the solo room on this phone", () => {
  it("has no code to share and no chat, and doesn't ask the server if it exists", async () => {
    const connect = vi.fn();
    useRoom.setState({ connect });
    await showRoom(roomState([you, bot(1)]), { code: "SOLO" });
    expect(connect).toHaveBeenCalledWith("SOLO", "Asha", false);
    expect(screen.getByText("On this phone")).toBeTruthy();
    expect(screen.queryByText("Share")).toBeNull();
    expect(screen.queryByRole("button", { name: /chat/i })).toBeNull();
    expect(vi.mocked(fetch)).not.toHaveBeenCalledWith("/api/rooms/SOLO");
  });
});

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

describe("playing solo", () => {
  beforeEach(() => markRulesSeen("qwixx"));
  /** Asha's Qwixx against one computer (seat p2), or against Ravi when `withRavi`. */
  function qwixxAgainst(withRavi = false): StateMessage {
    const base = qwixxState(qwixxTable(), false);
    if (withRavi) return base;
    const players = [you, { ...bot(2), id: "p2" }];
    return { ...base, room: { ...base.room, players } };
  }
  const soloButton = () => screen.queryByRole("button", { name: /^Solo options/ });

  it("the header 🤖 button names the level; its sheet changes the level mid-game", async () => {
    await showRoom(qwixxAgainst());
    expect(soloButton()?.getAttribute("aria-label")).toContain("Easy");
    fireEvent.click(soloButton() as HTMLElement);
    const sheet = screen.getByRole("dialog", { name: "Solo options" });
    fireEvent.click(within(sheet).getByRole("button", { name: "Hard" }));
    expect(sentOf("setBotLevel")).toEqual([{ type: "setBotLevel", level: "hard" }]);
  });

  it("restart asks first, and only then sends", async () => {
    await showRoom(qwixxAgainst());
    fireEvent.click(soloButton() as HTMLElement);
    const sheet = screen.getByRole("dialog", { name: "Solo options" });
    // Qwixx has no rounds: the whole game starts over.
    fireEvent.click(within(sheet).getByRole("button", { name: /Restart game/ }));
    expect(sentOf("restartRound")).toHaveLength(0);
    fireEvent.click(within(sheet).getByRole("button", { name: "Keep playing" }));
    fireEvent.click(within(sheet).getByRole("button", { name: /Restart game/ }));
    fireEvent.click(within(sheet).getByRole("button", { name: "Yes, restart" }));
    expect(sentOf("restartRound")).toEqual([{ type: "restartRound" }]);
  });

  it("isn't there when another person is at the table", async () => {
    await showRoom(qwixxAgainst(true));
    expect(soloButton()).toBeNull();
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

  it("the winner's chip celebrates and the others' are marked as lost; a draw marks nobody", async () => {
    markRulesSeen("qwixx");
    const over = finished(true);
    // Each marked chip: whose it is, and how they did.
    const marks = () =>
      [...document.querySelectorAll("li[data-result]")].map((li) => [
        li.textContent?.match(/Asha|Ravi|Kiran/)?.[0],
        li.getAttribute("data-result"),
      ]);
    await showRoom({ ...over, result: { over: true, winners: ["p2"] } });
    expect(marks()).toEqual([
      ["Asha", "lost"],
      ["Ravi", "won"],
    ]);
    expect(screen.getByTitle("winner")).toBeTruthy();
    cleanup();
    await showRoom({ ...over, result: { over: true, winners: [] } });
    expect(marks()).toEqual([]);
  });

  it("the game list comes alive under a mouse here too", async () => {
    markRulesSeen("qwixx");
    await showRoom(finished());
    const panel = document.querySelector('[data-game-panel="mendicot"]') as HTMLElement;
    const before = panel.innerHTML;
    fireEvent.pointerEnter(panel, { pointerType: "mouse" });
    expect(panel.innerHTML).not.toBe(before);
  });

  it("tapping another game offers Play now and Wait for family; the same game, Play again", async () => {
    markRulesSeen("qwixx");
    await showRoom(finished());
    fireEvent.click(panel("saripat"));
    const sheet = screen.getByRole("dialog", { name: "Play Saripat" });
    expect(within(sheet).getByRole("button", { name: /^Play now/ })).toBeTruthy();
    expect(within(sheet).getByRole("button", { name: /^Wait for family/ })).toBeTruthy();
    fireEvent.click(within(sheet).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(panel("qwixx"));
    const again = screen.getByRole("dialog", { name: "Play Qwixx" });
    fireEvent.click(within(again).getByRole("button", { name: /^Play again/ }));
    expect(sentOf("rematch")).toHaveLength(1);
    expect(sentOf("start")).toHaveLength(0);
  });
});

describe("tapping a game in the room", () => {
  const sheet = (name: string) => screen.getByRole("dialog", { name: `Play ${name}` });
  const choice = (s: HTMLElement, name: RegExp) =>
    within(s).getByRole("button", { name }) as HTMLButtonElement;

  it("alone: Solo play asks how good the computers are, seats them, then starts", async () => {
    await showRoom(roomState([you]));
    fireEvent.click(panel("mendicot"));
    const s = sheet("Mendicot");
    expect(choice(s, /^Solo play/).textContent).toContain("3 computers join");
    fireEvent.click(choice(s, /^Solo play/));
    expect(within(s).getByText("How good should the computers be?")).toBeTruthy();
    fireEvent.click(within(s).getByRole("button", { name: /^Hard/ }));
    expect(sentOf("setBotLevel")).toEqual([{ type: "setBotLevel", level: "hard" }]);
    expect(sentOf("addBot")).toHaveLength(3);
    expect(sentOf("start")).toHaveLength(0); // not until they're seated
    expect(screen.queryByRole("dialog")).toBeNull();

    setRoom(roomState([you, bot(1), bot(2)]));
    expect(sentOf("start")).toHaveLength(0);
    setRoom(roomState([you, bot(1), bot(2), bot(3)]));
    expect(sentOf("start")).toEqual([expect.objectContaining({ gameId: "mendicot" })]);
    expect(sentOf("addBot")).toHaveLength(3);
  });

  it("when the server stays out of reach, the same game starts on this phone instead", async () => {
    const connect = vi.fn();
    useRoom.setState({ connect });
    saveLocalRoom({ code: "SOLO", old: true });
    // Online solo play from home: this room already used its intent to seat computers.
    await showRoom(roomState([you]), { intent: { gameId: "qwixx", solo: true } });
    expect(sentOf("addBot").length).toBeGreaterThan(0);
    send.mockClear();
    vi.useFakeTimers();
    try {
      act(() => useRoom.setState({ conn: "connecting" }));
      fireEvent.click(panel("qwixx"));
      // A passing reconnect doesn't change what's offered.
      expect(within(sheet("Qwixx")).queryByRole("button", { name: /on this phone/ })).toBeNull();
      act(() => {
        vi.advanceTimersByTime(OFFLINE_OFFER_MS + 50);
      });
    } finally {
      vi.useRealTimers();
    }
    const s = sheet("Qwixx");
    // Only the phone's version: the server room's Solo play couldn't start.
    expect(within(s).getAllByRole("button", { name: /^Solo play/ })).toHaveLength(1);
    fireEvent.click(choice(s, /^Solo play on this phone/));
    await act(async () => {
      fireEvent.click(within(s).getByRole("button", { name: /^Medium/ }));
    });
    // Off to the room on this phone, a fresh game, which the intent starts.
    expect(connect).toHaveBeenLastCalledWith("SOLO", "Asha", false);
    expect(savedLocalRoom()).toBeNull();
    expect(sentOf("addBot")).toHaveLength(0);
    // The phone's room says hello: a fresh room screen seats its computers there.
    const here = roomState([you]);
    act(() =>
      useRoom.setState({ conn: "open", state: { ...here, room: { ...here.room, code: "SOLO" } } }),
    );
    await waitFor(() => expect(sentOf("addBot")).toHaveLength(soloSeats("qwixx") - 1));
  });

  it("with family here: Play now starts at once when everyone fits", async () => {
    await showRoom(roomState([you, guest(2)]));
    fireEvent.click(panel("qwixx"));
    const play = choice(sheet("Qwixx"), /^Play now/);
    expect(play.textContent).toContain("Everyone here plays");
    fireEvent.click(play);
    expect(sentOf("addBot")).toHaveLength(0);
    expect(sentOf("start")).toEqual([expect.objectContaining({ gameId: "qwixx" })]);
  });

  it("Wait for family just picks the game and closes the sheet", async () => {
    await showRoom(roomState([you]));
    fireEvent.click(panel("badamsaat"));
    fireEvent.click(choice(sheet("Badam Saat"), /^Wait for family/));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(panel("badamsaat").getAttribute("aria-pressed")).toBe("true");
    expect(sent()).toEqual([]);
  });

  it("Play now is off, with the reason, when the game can't seat everyone here", async () => {
    await showRoom(roomState([you, guest(2), guest(3), guest(4)]));
    fireEvent.click(panel("fivethreetwo"));
    const s = sheet("5-3-2");
    expect(choice(s, /^Play now/).disabled).toBe(true);
    expect(within(s).getByText("5-3-2 needs 3 players online (4 now).")).toBeTruthy();
  });

  it("the sheet's picture comes alive once it opens", async () => {
    await showRoom(roomState([you]));
    vi.useFakeTimers();
    try {
      fireEvent.click(panel("mendicot"));
      const photo = document.querySelector("[data-sheet-photo]") as HTMLElement;
      const before = photo.innerHTML;
      act(() => {
        vi.advanceTimersByTime(SHEET_PLAY_MS + 50);
      });
      expect(photo.innerHTML).not.toBe(before);
    } finally {
      vi.useRealTimers();
    }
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
