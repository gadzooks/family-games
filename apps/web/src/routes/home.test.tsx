// @vitest-environment happy-dom
// The home page's game collage: pointing at a tile brings its picture to life, and tapping
// a tile opens the sheet with the two ways to play (Solo play with computers, or a room to
// wait for family in).
import { getGame } from "@fg/games";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SHEET_PLAY_MS } from "../components/play-sheet";
import { shownGames } from "../games/registry";
import {
  savedLocalRoom,
  savedSession,
  saveLastRoom,
  saveLocalRoom,
  saveName,
  saveSignIn,
  saveStreak,
} from "../storage";
import Home from "./home";

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

const showHome = () =>
  render(
    <MemoryRouter>
      <Home />
    </MemoryRouter>,
  );
const tile = (id: string) => document.querySelector(`[data-game-tile="${id}"]`) as HTMLElement;
const ids = shownGames.map((g) => g.id);

describe("home collage", () => {
  it("shows a tile for every game", () => {
    showHome();
    const collage = screen.getByRole("region", { name: "Games you can play" });
    for (const g of shownGames) {
      expect(within(collage).getByRole("button", { name: `Play ${g.name}` })).toBeTruthy();
    }
  });

  it("shows the win streak while it runs, then the best one to beat", () => {
    showHome();
    expect(document.querySelector("[data-streak-chip]")).toBeNull();
    cleanup();
    saveStreak({ count: 3, best: 5 });
    showHome();
    expect(document.querySelector("[data-streak-chip]")?.textContent).toContain(
      "3 wins in a row · Hat-trick!",
    );
    cleanup();
    saveStreak({ count: 0, best: 5 });
    showHome();
    expect(screen.getByText("🔥 Best streak: 5 wins. Beat it!")).toBeTruthy();
  });

  it.each(ids)("pointing a mouse at %s brings its picture to life", (id) => {
    showHome();
    const before = tile(id).innerHTML;
    fireEvent.pointerEnter(tile(id), { pointerType: "mouse" });
    expect(tile(id).innerHTML).not.toBe(before);
  });

  it("a touch doesn't (the tap opens the sheet instead)", () => {
    showHome();
    const before = tile("badamsaat").innerHTML;
    fireEvent.pointerEnter(tile("badamsaat"), { pointerType: "touch" });
    expect(tile("badamsaat").innerHTML).toBe(before);
  });

  it.each(ids)("tapping %s offers Solo play and Wait for family", (id) => {
    showHome();
    fireEvent.click(tile(id));
    const name = getGame(id)?.name;
    const sheet = screen.getByRole("dialog", { name: `Play ${name}` });
    expect(within(sheet).getByRole("button", { name: /^Wait for family/ })).toBeTruthy();
    // Games without computer players only offer the room.
    const solo = within(sheet).queryByRole("button", { name: /^Solo play/ });
    expect(!!solo).toBe(!!getGame(id)?.bot);
  });

  it("the sheet's picture comes alive once it opens", () => {
    vi.useFakeTimers();
    try {
      showHome();
      fireEvent.click(tile("badamsaat"));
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

  it("Solo play asks how good the computers should be; Back returns to the two choices", () => {
    showHome();
    fireEvent.click(tile("mendicot"));
    const sheet = screen.getByRole("dialog", { name: "Play Mendicot" });
    fireEvent.click(within(sheet).getByRole("button", { name: /^Solo play/ }));
    expect(within(sheet).getByText("How good should the computers be?")).toBeTruthy();
    fireEvent.click(within(sheet).getByRole("button", { name: "← Back" }));
    expect(within(sheet).getByRole("button", { name: /^Wait for family/ })).toBeTruthy();
  });
});

/** Where the app went, and what it carried there. */
function Where() {
  const location = useLocation();
  return <p data-testid="where">{`${location.pathname} ${JSON.stringify(location.state)}`}</p>;
}

describe("solo play with no server", () => {
  it("when the server can't be reached, the game starts on this phone instead", async () => {
    saveName("Asha");
    saveLocalRoom({ code: "SOLO", old: true });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("offline");
      }),
    );
    render(
      <MemoryRouter>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/room/:code" element={<Where />} />
        </Routes>
      </MemoryRouter>,
    );
    fireEvent.click(tile("qwixx"));
    const sheet = screen.getByRole("dialog", { name: "Play Qwixx" });
    fireEvent.click(within(sheet).getByRole("button", { name: /^Solo play/ }));
    await act(async () => {
      fireEvent.click(within(sheet).getByRole("button", { name: /^Easy/ }));
    });
    expect(screen.getByTestId("where").textContent).toBe(
      '/room/SOLO {"gameId":"qwixx","solo":true,"level":"easy"}',
    );
    // A new game, not last time's.
    expect(savedLocalRoom()).toBeNull();
  });
});

describe("home with no network", () => {
  it("offers only solo play, keeps the sign-in, and comes back when the network does", async () => {
    let online = false;
    vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
    saveSignIn("s1", { id: "r1", name: "Ravi" });
    saveLastRoom("KQRT", "qwixx");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("offline");
      }),
    );
    await act(async () => {
      showHome();
    });
    expect(screen.getByRole("status").textContent).toMatch(/offline/);
    // Offline isn't signed out: only the server refusing the session is.
    expect(document.querySelector("[data-signed-in]")?.textContent).toBe("Ravi");
    expect(screen.queryByRole("button", { name: "Not you?" })).toBeNull();
    for (const gone of ["Create a room", "Join"]) {
      expect(screen.queryByRole("button", { name: gone })).toBeNull();
    }
    expect(screen.queryByRole("link", { name: /Family scores|Back to/ })).toBeNull();
    fireEvent.click(tile("qwixx"));
    const sheet = screen.getByRole("dialog", { name: "Play Qwixx" });
    expect(within(sheet).getByRole("button", { name: /^Solo play/ })).toBeTruthy();
    expect(within(sheet).queryByRole("button", { name: /^Wait for family/ })).toBeNull();

    online = true;
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    expect(screen.queryByRole("status")).toBeNull();
    expect(within(sheet).getByRole("button", { name: /^Wait for family/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Create a room" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Back to Qwixx/ })).toBeTruthy();
    vi.restoreAllMocks();
  });
});

describe("home with no network, a solo game kept", () => {
  it("goes back to the game on this phone, even after visiting a family room", () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    saveLocalRoom({ code: "SOLO", game: { id: "qwixx" } });
    saveLastRoom("KQRT", "badamsaat");
    showHome();
    const back = screen.getByRole("link", { name: /Back to Qwixx/ });
    expect(back.getAttribute("href")).toBe("/room/SOLO");
    vi.restoreAllMocks();
  });
});

describe("home sign-in", () => {
  it("a guest sees Who's playing? and the name box", () => {
    showHome();
    expect(screen.getByRole("button", { name: /Who's playing\?/ })).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Your name" })).toBeTruthy();
  });

  it("a signed-in device plays as its profile, and drops it if the session is gone", async () => {
    saveSignIn("s1", { id: "r1", name: "Ravi" });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ error: "Not signed in" }, { status: 401 })),
    );
    showHome();
    expect(screen.getByText("Ravi").dataset.signedIn).toBe("r1");
    expect(screen.queryByRole("textbox", { name: "Your name" })).toBeNull();
    // /api/me said the session was reset: back to guest.
    expect(await screen.findByRole("textbox", { name: "Your name" })).toBeTruthy();
    expect(savedSession()).toBeNull();
    vi.unstubAllGlobals();
  });
});
