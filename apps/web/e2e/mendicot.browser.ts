// Multi-device Mendicot checks. Run with `pnpm test:browser`.
import { type Browser, expect, type Locator, type Page, test } from "@playwright/test";

async function phone(browser: Browser): Promise<Page> {
  const ctx = await browser.newContext(test.info().project.use);
  await ctx.addInitScript(() => {
    // Skip the first-time "How to play" walkthrough, as a returning player would.
    localStorage.setItem("fg:rules-seen:mendicot", "1");
    // Computers hurry (¼ of the wait) when every person at the table has this on.
    localStorage.setItem("fg:fast-bots", "1");
  });
  return ctx.newPage();
}

/** The first name creates a room; the others join by link. Pages come back in name order. */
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

/** Double-tap a card in the fanned hand, on its corner rank (the part a finger can reach). */
async function doubleTap(card: Locator): Promise<void> {
  await card.locator(":scope > span > span").first().dblclick();
}

/** Phones that have had the score card pop up by itself. */
const scoreCardsSeen = new WeakSet<Page>();

/** Whatever this phone is asked to do right now, do the simplest thing. Returns false if idle. */
async function move(p: Page): Promise<boolean> {
  // The score card pops up after every hand; close it to get back to the table.
  const scores = p.locator("[data-score-card]");
  if (await scores.isVisible()) {
    scoreCardsSeen.add(p);
    await scores.getByRole("button", { name: "Close" }).click();
    await expect(scores).toHaveCount(0);
  }
  const bar = p.locator("[data-action-bar]");
  const text = (await bar.textContent()) ?? "";
  if (!/Your move/.test(text)) return false;
  const choice = p.locator("[data-trump-choice]").first();
  if (await choice.isVisible()) {
    await choice.click();
    return true;
  }
  const deal = p.getByRole("button", { name: /^Deal hand/ });
  if (await deal.isVisible()) {
    await deal.click();
    return true;
  }
  const card = p.locator('[data-hand] button[aria-label$="playable"]').first();
  if (await card.count()) {
    await doubleTap(card);
    return true;
  }
  return false;
}

test("four phones choose trumps, play a trick, and keep watchers out", async ({ browser }) => {
  test.setTimeout(90_000);
  const { pages, url } = await room(browser, ["Asha", "Ravi", "Kiran", "Dev"]);
  const [asha] = pages as [Page, ...Page[]];
  await asha.getByRole("button", { name: /^Mendicot/ }).click();
  await asha.getByRole("button", { name: "Start game" }).click();

  // Everyone sees 5 cards while one player chooses trumps.
  for (const p of pages) await expect(p.locator("[data-hand] button")).toHaveCount(5);
  const makers = [];
  for (const p of pages) {
    if (await p.locator("[data-trump-choice]").first().isVisible()) makers.push(p);
  }
  expect(makers).toHaveLength(1);
  await (makers[0] as Page).locator('[data-trump-choice="S"]').click();
  for (const p of pages) {
    await expect(p.locator('[data-trump="S"]')).toBeVisible();
    await expect(p.locator("[data-hand] button")).toHaveCount(13);
  }

  // Play the first trick; it goes into the pile in the middle.
  await expect
    .poll(
      async () => {
        for (const p of pages) {
          if (await asha.locator("[data-trick-winner]").count()) return 1;
          await move(p);
        }
        return asha.locator("[data-trick-winner]").count();
      },
      { timeout: 30_000, intervals: [300] },
    )
    .toBe(1);
  for (const p of pages) {
    await expect(p.locator("[data-hand] button")).toHaveCount(12);
    await expect(p.locator('[data-pile="1"]')).toBeVisible();
  }

  // A fifth person can't watch: hands are secret.
  const eve = await phone(browser);
  await eve.goto(url);
  await eve.getByRole("textbox").fill("Eve");
  await eve.getByRole("button", { name: "Join room" }).click();
  await expect(eve.getByText("Can't join right now")).toBeVisible();
  await expect(eve.getByText(/can't be watched/)).toBeVisible();
});

test("one player and three computers play several hands", async ({ browser }) => {
  test.setTimeout(180_000);
  const { pages } = await room(browser, ["Asha"]);
  const [asha] = pages as [Page];
  await asha.getByRole("button", { name: /^Mendicot/ }).click();
  for (let i = 0; i < 3; i++) await asha.getByRole("button", { name: "🤖 Add computer" }).click();
  await expect(asha.getByRole("button", { name: "🤖 Add computer" })).toBeDisabled();
  await asha.getByRole("button", { name: "Start game" }).click();

  // Everything fits on one phone screen during play: table, action bar, hand and dock.
  await expect(asha.locator("[data-hand] button").first()).toBeVisible();
  const vh = asha.viewportSize()?.height ?? 0;
  for (const sel of [
    "section[aria-label=Table]",
    "[data-action-bar]",
    "[data-hand]",
    "[data-dock]",
  ]) {
    const box = await asha.locator(sel).boundingBox();
    expect(box && box.y + box.height <= vh + 1, `${sel} fits`).toBe(true);
  }
  expect(await asha.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  // Play until hand 3 has been dealt, catching a screenshot with a pile on the table.
  let shot = false;
  await expect
    .poll(
      async () => {
        if (!shot && (await asha.locator("[data-pile]").isVisible())) {
          shot = true;
          await asha.screenshot({ path: test.info().outputPath("pile.png") });
        }
        await move(asha);
        // The table (with the hand number) is hidden while a hand's summary shows.
        const hand = asha.locator("section[aria-label=Table] strong");
        return (await hand.count()) ? Number((await hand.textContent()) ?? 0) : 0;
      },
      { timeout: 160_000, intervals: [200] },
    )
    .toBeGreaterThanOrEqual(3);
  expect(shot).toBe(true);
  // The score card popped up by itself after each hand.
  expect(scoreCardsSeen.has(asha)).toBe(true);
  await asha.getByRole("button", { name: "Scores" }).click();
  await expect(asha.locator("[data-score-card] li")).toHaveCount(2);
  await asha.screenshot({ path: test.info().outputPath("scores.png") });
});

test("a first-time player gets the how-to-play cards", async ({ browser }) => {
  const ctx = await browser.newContext(test.info().project.use);
  const newbie = await ctx.newPage();
  await newbie.goto("/");
  await newbie.getByRole("textbox", { name: "Your name" }).fill("Asha");
  await newbie.getByRole("button", { name: "Create a room" }).click();
  await newbie.getByRole("button", { name: "How to play Mendicot" }).click();
  const rules = newbie.getByRole("dialog", { name: "How to play Mendicot" });
  await expect(rules.getByRole("heading", { name: "Two teams" })).toBeVisible();
  for (let i = 0; i < 4; i++) await rules.getByRole("button", { name: "Next" }).click();
  await expect(rules.getByRole("heading", { name: "The pile in the middle" })).toBeVisible();
  await newbie.screenshot({ path: test.info().outputPath("rules.png") });
  await rules.getByRole("button", { name: "Next" }).click();
  await rules.getByRole("button", { name: "Let's play!" }).click();
  await expect(rules).toBeHidden();
});
