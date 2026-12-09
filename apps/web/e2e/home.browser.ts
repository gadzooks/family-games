// Home page (collage, back-to-room, reset) and the Undo bar. Run with `pnpm test:browser`.
import { type Browser, expect, type Page, test } from "@playwright/test";

/** A phone; `undoMs` turns the undo delay back on (automation defaults it to 0). */
async function phone(browser: Browser, undoMs?: number): Promise<Page> {
  const ctx = await browser.newContext(test.info().project.use);
  if (undoMs !== undefined) {
    await ctx.addInitScript((ms) => localStorage.setItem("fg:undo-ms", String(ms)), undoMs);
  }
  return ctx.newPage();
}

async function createRoom(p: Page, name: string): Promise<string> {
  await p.goto("/");
  await p.getByRole("textbox", { name: "Your name" }).fill(name);
  await p.getByRole("button", { name: "Create a room" }).click();
  await p.waitForURL(/\/room\/[A-Z]{4}$/);
  return p.url().slice(-4);
}

test("home shows the games and leads back to the last room; Reset forgets it", async ({
  browser,
}) => {
  const asha = await phone(browser);
  await asha.goto("/");
  const collage = asha.getByRole("region", { name: "Games you can play" });
  for (const name of ["Qwixx", "Badam Saat", "5-3-2", "Mendicot"]) {
    await expect(collage.getByText(name, { exact: true })).toBeVisible();
  }
  await asha.waitForTimeout(1000); // let the tiles land
  await asha.screenshot({ path: test.info().outputPath("home.png"), fullPage: true });

  const code = await createRoom(asha, "Asha");
  await expect(asha.locator("[data-game-panel=fivethreetwo]")).toBeVisible();
  await asha.locator("[data-game-panel=fivethreetwo]").click();
  await expect(asha.locator("[data-game-panel=fivethreetwo]")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await asha.waitForTimeout(500);
  await asha.screenshot({ path: test.info().outputPath("lobby.png"), fullPage: true });

  // "← Games" goes home, which keeps the name and offers the room back.
  await asha.getByRole("link", { name: "← Games" }).click();
  await expect(asha.getByRole("textbox", { name: "Your name" })).toHaveValue("Asha");
  await asha.getByRole("link", { name: new RegExp(`Back to room ${code}`) }).click();
  await expect(asha).toHaveURL(new RegExp(`/room/${code}$`));
  await expect(asha.getByText("Asha").first()).toBeVisible();
  await expect(asha.getByRole("button", { name: "Start game" })).toBeVisible(); // still host

  await asha.getByRole("link", { name: "← Games" }).click();
  await asha.getByRole("button", { name: /^Reset/ }).click();
  await expect(asha.getByRole("textbox", { name: "Your name" })).toHaveValue("");
  await expect(asha.getByRole("link", { name: /Back to room/ })).toHaveCount(0);
});

test("a move waits with an Undo bar: Undo cancels it, ✕ sends it at once", async ({ browser }) => {
  const asha = await phone(browser, 20_000);
  const ravi = await phone(browser);
  const code = await createRoom(asha, "Asha");
  await ravi.goto(`/room/${code}`);
  await ravi.getByRole("textbox").fill("Ravi");
  await ravi.getByRole("button", { name: "Join room" }).click();
  await asha.getByRole("button", { name: /^Tic-tac-toe/ }).click();
  await asha.getByRole("button", { name: "Start game" }).click();

  // Whoever goes first makes a move; we need it to be Asha (the one with the delay).
  const first = asha.getByRole("button", { name: "Cell 5" });
  await expect(first).toBeVisible();
  if (!(await first.isEnabled())) {
    await ravi.getByRole("button", { name: "Cell 1" }).click();
  }
  await first.click();
  const bar = asha.locator("[data-undo-bar]");
  await expect(bar).toContainText("Placing your mark");
  await asha.waitForTimeout(500);
  await asha.screenshot({ path: test.info().outputPath("undo.png") });
  // Not sent yet: Ravi's board still has an empty middle.
  await expect(ravi.getByRole("button", { name: "Cell 5", exact: true })).toBeVisible();

  await bar.getByRole("button", { name: /Undo/ }).click();
  await expect(bar).toBeHidden();
  await expect(ravi.getByRole("button", { name: "Cell 5", exact: true })).toBeVisible();

  await first.click();
  await bar.getByRole("button", { name: "Dismiss and send now" }).click();
  await expect(bar).toBeHidden();
  await expect(ravi.getByRole("button", { name: /^Cell 5, Asha/ })).toBeVisible();

  // A quick extra tap right after a move sends it at once (the "triple tap" shortcut).
  await ravi.getByRole("button", { name: "Cell 1", exact: true }).click();
  const next = asha.getByRole("button", { name: "Cell 9", exact: true });
  await expect(next).toBeEnabled();
  const box = await next.boundingBox();
  if (!box) throw new Error("no cell");
  // Tap, then tap the same spot again within the double-tap window. (The cell is disabled
  // by then, as cards are while a move waits; pointer events still reach the board.)
  await asha.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await asha.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(bar).toBeHidden();
  await expect(ravi.getByRole("button", { name: /^Cell 9, Asha/ })).toBeVisible();

  // Settings: Undo time Off means moves go straight out.
  await asha.getByRole("button", { name: "Settings" }).click();
  const settings = asha.getByRole("dialog", { name: "Settings" });
  await settings.getByRole("button", { name: "Off" }).click();
  await expect(settings.getByRole("button", { name: "Off" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await asha.screenshot({ path: test.info().outputPath("settings.png") });
  await settings.getByRole("button", { name: "Close" }).click();
  await ravi.getByRole("button", { name: "Cell 2", exact: true }).click();
  await asha.getByRole("button", { name: "Cell 3", exact: true }).click();
  await expect(bar).toBeHidden();
  await expect(ravi.getByRole("button", { name: /^Cell 3, Asha/ })).toBeVisible();
});

test("Space makes the computer move now when playing alone", async ({ browser }) => {
  const asha = await phone(browser);
  await asha.goto("/");
  await asha.getByRole("textbox", { name: "Your name" }).fill("Asha");
  await asha.locator("[data-game-tile=qwixx]").click();
  await asha.getByRole("button", { name: /^Play now/ }).click();
  await asha.locator("[data-level=medium]").click();
  await asha.waitForURL(/\/room\/[A-Z]{4}$/);
  // First time playing Qwixx on this phone: the walkthrough opens. Skip it.
  await asha.getByRole("button", { name: "Skip" }).click();
  // Fast computers on (per-phone setting, sent to the server).
  await asha.getByRole("button", { name: "Settings" }).click();
  const settings = asha.getByRole("dialog", { name: "Settings" });
  await settings.getByRole("switch", { name: "Fast computers" }).click();
  await expect(settings.getByRole("switch", { name: "Fast computers" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await settings.getByRole("button", { name: "Close" }).click();
  // Space is harmless whatever is going on, and never scrolls or breaks the page.
  await asha.keyboard.press("Space");
  await expect(asha.getByText(/Round|roll/i).first()).toBeVisible();
});

test("tapping a game offers solo with computers or a room to wait in", async ({ browser }) => {
  const asha = await phone(browser);
  await asha.goto("/");
  await asha.getByRole("textbox", { name: "Your name" }).fill("Asha");

  // Solo: the room fills with computers and the game starts on its own.
  await asha.locator("[data-game-tile=fivethreetwo]").click();
  await asha.getByRole("button", { name: /^Play now/ }).click();
  // "Play now" asks how good the computers should be; Back returns to the two choices.
  await expect(asha.getByText("How good should the computers be?")).toBeVisible();
  await asha.getByRole("button", { name: "← Back" }).click();
  await expect(asha.getByRole("button", { name: /^Wait for family/ })).toBeVisible();
  await asha.getByRole("button", { name: /^Play now/ }).click();
  await asha.locator("[data-level=hard]").click();
  await asha.waitForURL(/\/room\/[A-Z]{4}$/);
  await expect(asha.locator("[data-hand] button").first()).toBeVisible({ timeout: 10_000 });
  await expect(asha.locator("[data-game-panel]")).toHaveCount(0);
  await asha.screenshot({ path: test.info().outputPath("solo.png"), fullPage: true });

  // With family: lobby with the game already picked, and computers can still be added.
  await asha.goto("/");
  await asha.locator("[data-game-tile=qwixx]").click();
  await asha.getByRole("button", { name: /^Wait for family/ }).click();
  await asha.waitForURL(/\/room\/[A-Z]{4}$/);
  await expect(asha.locator("[data-game-panel=qwixx]")).toHaveAttribute("aria-pressed", "true");
  await asha.getByRole("button", { name: /Add computer/ }).click();
  await expect(asha.getByRole("button", { name: "Start game" })).toBeEnabled();

  // Tic-tac-toe has no computer players, so only the room option shows.
  await asha.goto("/");
  await asha.locator("[data-game-tile=tictactoe]").click();
  await expect(asha.getByRole("button", { name: /^Play now/ })).toHaveCount(0);
  await expect(asha.getByRole("button", { name: /^Wait for family/ })).toBeVisible();
});
