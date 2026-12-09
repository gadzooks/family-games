// Multi-device Qwixx checks: each player is a separate browser context (own storage,
// like a separate phone). Run with `pnpm test:browser`.
import { type Browser, expect, type Page, test } from "@playwright/test";

async function phone(browser: Browser, seenRules = true): Promise<Page> {
  const ctx = await browser.newContext(test.info().project.use);
  // Most tests skip the first-time "How to play" walkthrough, as a returning player would.
  if (seenRules) await ctx.addInitScript(() => localStorage.setItem("fg:rules-seen:qwixx", "1"));
  return ctx.newPage();
}

/** Asha creates a room; the others join by link. Returns pages in the same order as names. */
async function room(browser: Browser, names: string[]): Promise<{ pages: Page[]; url: string }> {
  const pages = await Promise.all(names.map(() => phone(browser)));
  const [host, ...rest] = pages as [Page, ...Page[]];
  await host.goto("/");
  await host.getByRole("textbox", { name: "Your name" }).fill(names[0] as string);
  await host.getByRole("button", { name: "Create a room" }).click();
  await host.waitForURL(/\/room\/[A-Z]{4}$/);
  const url = host.url();
  for (const [i, p] of rest.entries()) {
    await p.goto(url);
    await p.getByRole("textbox").fill(names[i + 1] as string);
    await p.getByRole("button", { name: "Join room" }).click();
    await expect(p.getByText(`Waiting for ${names[0]} to start`)).toBeVisible();
  }
  return { pages, url };
}

async function startQwixxAndRoll(host: Page): Promise<number> {
  await host.getByRole("button", { name: /^Qwixx/ }).click();
  await host.getByRole("button", { name: "Start game" }).click();
  await host.getByRole("button", { name: /Roll the dice/ }).click();
  const text = await host.getByText(/White dice: \d+/).textContent();
  return Number(text?.match(/\d+/)?.[0]);
}

const mySheet = (p: Page) => p.locator('[data-sheet="mine"]');
const legalCells = (p: Page) => mySheet(p).locator('button[aria-label$="available"]');

test("dice fade before a roll and tumble when rolled", async ({ browser }) => {
  const { pages } = await room(browser, ["Asha", "Ravi"]);
  const [asha, ravi] = pages as [Page, Page];
  await asha.getByRole("button", { name: /^Qwixx/ }).click();
  await asha.getByRole("button", { name: "Start game" }).click();

  const dice = ravi.locator("[data-dice]");
  await expect(dice).toHaveAttribute("data-dice", "stale");
  await asha.getByRole("button", { name: /Roll the dice/ }).click();
  // Everyone sees the tumble, then the dice settle.
  await expect(dice).toHaveAttribute("data-dice", "rolling");
  await expect(dice.locator("[data-straggler]").first()).toBeAttached();
  // The result stays hidden until the last die lands.
  await expect(ravi.getByText("Rolling…")).toBeVisible();
  await expect(legalCells(ravi)).toHaveCount(0);
  await expect(dice).toHaveAttribute("data-dice", "rolled");
  await expect(legalCells(ravi)).toHaveCount(4);
});

test("emoji reactions show on everyone's screen, then disappear", async ({ browser }) => {
  const { pages } = await room(browser, ["Asha", "Ravi"]);
  const [asha, ravi] = pages as [Page, Page];
  await asha.getByRole("button", { name: "Reactions" }).click();
  await asha.getByRole("button", { name: "React 🎉" }).click();
  await expect(ravi.locator('[data-reaction="🎉"]')).toContainText("Asha");
  await expect(ravi.locator("[data-reaction]")).toHaveCount(0);
});

test("tap selects, Change/re-tap deselects, Confirm crosses off", async ({ browser }) => {
  const { pages } = await room(browser, ["Asha", "Ravi"]);
  const [asha] = pages as [Page, Page];
  const sum = await startQwixxAndRoll(asha);

  const red = mySheet(asha).getByRole("button", { name: `red ${sum}, available` });
  await red.click();
  await expect(red).toHaveAttribute("aria-pressed", "true");
  await expect(asha.getByText(`Cross off ${sum} in red?`)).toBeVisible();

  await red.click(); // tap again: deselect
  await expect(red).toHaveAttribute("aria-pressed", "false");
  await expect(asha.getByRole("button", { name: /^Pass/ })).toBeVisible();

  await red.click();
  await asha.getByRole("button", { name: "Change" }).click();
  await expect(asha.getByRole("button", { name: /^Pass/ })).toBeVisible();

  const yellow = mySheet(asha).getByRole("button", { name: `yellow ${sum}, available` });
  await yellow.click();
  await asha.getByRole("button", { name: `✓ Cross off ${sum}` }).click();
  await expect(mySheet(asha).getByRole("button", { name: `yellow ${sum}, crossed` })).toBeVisible();
});

test("spectators, view-as and tap hints", async ({ browser }) => {
  test.setTimeout(120_000); // plays a whole game; slower against a real deployment
  const { pages, url } = await room(browser, ["Asha", "Ravi"]);
  const [asha, ravi] = pages as [Page, Page];
  // This test is about game flow: skip the dice animation so a whole game plays quickly.
  for (const p of [asha, ravi]) await p.emulateMedia({ reducedMotion: "reduce" });
  const sum = await startQwixxAndRoll(asha);

  // Mid-game joiner becomes a spectator, sees highlights but can't act.
  const kiran = await phone(browser);
  await kiran.goto(url);
  await kiran.getByRole("textbox").fill("Kiran");
  await kiran.getByRole("button", { name: "Join room" }).click();
  await expect(kiran.getByText("👀 Spectating")).toBeVisible();
  await expect(kiran.getByText(/Watching:.*Kiran \(you\)/)).toBeVisible();
  await expect(legalCells(kiran)).toHaveCount(4);
  await expect(legalCells(kiran).first()).toBeDisabled();
  await kiran.getByRole("button", { name: /Ravi/ }).click();
  await expect(kiran.getByText("Ravi's sheet")).toBeVisible();

  // A player views another's screen read-only, then goes back.
  await asha.getByRole("button", { name: /Ravi/ }).click();
  await expect(asha.getByText("Ravi's sheet")).toBeVisible();
  await expect(asha.getByRole("button", { name: /^Pass/ })).toBeDisabled();
  await asha.getByRole("button", { name: "Back to my sheet" }).click();
  await expect(asha.getByText("Your sheet")).toBeVisible();

  // Tapping a number that isn't the sum explains why. (aria-disabled, but still tappable.)
  const wrong = sum === 7 ? 8 : 7;
  await mySheet(asha)
    .getByRole("button", { name: `red ${wrong}`, exact: true })
    .click({ force: true });
  await expect(asha.getByRole("alert")).toHaveText(
    `White dice show ${sum} — tap a highlighted ${sum}, or Pass`,
  );

  // Reload keeps the spectator role.
  await kiran.reload();
  await expect(kiran.getByText("👀 Spectating")).toBeVisible();

  // Pass until the game ends (4 penalties), then Kiran takes a seat for the rematch.
  for (let i = 0; i < 100 && !(await asha.getByText("Game over").isVisible()); i++) {
    for (const p of [asha, ravi]) {
      const roll = p.getByRole("button", { name: /Roll the dice/ });
      const pass = p.getByRole("button", { name: /^Pass/ });
      // isVisible() doesn't wait; avoid auto-waiting on buttons that aren't there.
      if (await roll.isVisible()) await roll.click({ timeout: 2000 }).catch(() => {});
      // Short timeout: over a real network the button can vanish between the two checks.
      else if ((await pass.isVisible()) && (await pass.isEnabled({ timeout: 500 })))
        await pass.click({ timeout: 2000 }).catch(() => {});
    }
  }
  await expect(kiran.getByText("Game over")).toBeVisible();
  await expect(kiran.getByRole("status").filter({ hasText: "🏆" })).toBeVisible();
  await kiran.getByRole("button", { name: "Take a seat" }).click();
  await expect(kiran.getByText("👀 Spectating")).toHaveCount(0);
  // Game over: the host gets Play again at the top; everyone else waits for the host.
  await expect(
    asha.locator("[data-next-game]").getByRole("button", { name: "Play again" }),
  ).toBeVisible();
  await expect(kiran.getByText(/Waiting for Asha to start the next game/)).toBeVisible();
  // After the game, tapping a game asks before starting it; Cancel leaves things be.
  await asha.locator("[data-game-panel=badamsaat]").click();
  const ask = asha.getByRole("dialog", { name: "Start Badam Saat" });
  await expect(ask.getByRole("heading", { name: "Start Badam Saat?" })).toBeVisible();
  await ask.getByRole("button", { name: "Cancel" }).click();
  await expect(ask).toBeHidden();
  await asha.locator("[data-game-panel=qwixx]").click();
  await asha
    .getByRole("dialog", { name: "Start Qwixx" })
    .getByRole("button", { name: "Play again" })
    .click();
  await expect(kiran.getByText("Your sheet")).toBeVisible();
});

test("first-time players get the walkthrough once; ? brings it back", async ({ browser }) => {
  const { pages } = await room(browser, ["Asha"]);
  const [asha] = pages as [Page];
  const newbie = await phone(browser, false);
  await newbie.goto(asha.url());
  await newbie.getByRole("textbox").fill("Ravi");
  await newbie.getByRole("button", { name: "Join room" }).click();
  await asha.getByRole("button", { name: /^Qwixx/ }).click();
  await asha.getByRole("button", { name: "Start game" }).click();

  const rules = newbie.getByRole("dialog", { name: "How to play Qwixx" });
  await expect(rules).toBeVisible();
  await expect(asha.getByRole("dialog")).toHaveCount(0); // Asha has seen it before
  await expect(rules.getByRole("heading", { name: "Qwixx in 30 seconds" })).toBeVisible();
  await rules.getByRole("button", { name: "Next" }).click();
  await expect(rules.getByRole("heading", { name: "Cross off numbers" })).toBeVisible();
  await rules.getByRole("button", { name: "Skip" }).click();
  await expect(rules).toBeHidden();

  await newbie.reload();
  await expect(newbie.locator('[data-sheet="mine"]')).toBeVisible();
  await expect(rules).toBeHidden();
  await newbie.getByRole("button", { name: "How to play" }).click();
  await expect(rules).toBeVisible();
});
