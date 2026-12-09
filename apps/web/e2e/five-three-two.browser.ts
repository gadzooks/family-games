// Multi-device 5-3-2 checks. Run with `pnpm test:browser`.
import { type Browser, expect, type Locator, type Page, test } from "@playwright/test";

async function phone(browser: Browser): Promise<Page> {
  const ctx = await browser.newContext(test.info().project.use);
  await ctx.addInitScript(() => {
    // Skip the first-time "How to play" walkthrough, as a returning player would.
    localStorage.setItem("fg:rules-seen:fivethreetwo", "1");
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

/** Whatever this phone is asked to do right now, do the simplest thing. Returns false if idle. */
async function move(p: Page): Promise<boolean> {
  const bar = p.locator("[data-action-bar]");
  const text = (await bar.textContent()) ?? "";
  if (!/Your move/.test(text)) return false;
  const choice = p.locator("[data-trump-choice]").first();
  if (await choice.isVisible()) {
    await choice.click();
    await p.getByRole("button", { name: /^Yes, / }).click();
    return true;
  }
  // The face-down cards overlap; the last one is on top, so nothing covers it.
  const down = p.locator("[data-face-down] button:enabled").last();
  if (await down.isVisible()) {
    await down.click();
    return true;
  }
  // Wait out the last trick (the score card pops up after it) before dealing on.
  const deal = p.getByRole("button", { name: /^Deal round/ });
  if ((await deal.isVisible()) && !(await p.locator("[data-last-trick]").isVisible())) {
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

test("three phones choose trumps, play a trick, and keep watchers out", async ({ browser }) => {
  const { pages, url } = await room(browser, ["Asha", "Ravi", "Kiran"]);
  const [asha] = pages as [Page, Page, Page];
  await asha.getByRole("button", { name: /^5-3-2/ }).click();
  await asha.getByRole("button", { name: "Start game" }).click();

  // Everyone sees 5 cards while one player chooses trumps.
  for (const p of pages) await expect(p.locator("[data-hand] button")).toHaveCount(5);
  const makers = [];
  for (const p of pages) {
    if (await p.locator("[data-trump-choice]").first().isVisible()) makers.push(p);
  }
  expect(makers).toHaveLength(1);
  const maker = makers[0] as Page;
  // Picking a suit asks first; Change goes back to the four suits.
  await maker.locator('[data-trump-choice="S"]').click();
  await expect(maker.getByText("Make Spades trumps?")).toBeVisible();
  await maker.getByRole("button", { name: "Change" }).click();
  await maker.locator('[data-trump-choice="H"]').click();
  await maker.getByRole("button", { name: "Yes, Hearts" }).click();
  for (const p of pages) {
    await expect(p.locator('[data-trump="H"]')).toBeVisible();
    await expect(p.locator("[data-hand] button")).toHaveCount(10);
  }

  // Play the first trick: whoever's move it is double-taps a playable card.
  await expect
    .poll(
      async () => {
        // Stop as soon as the trick is won, before its winner leads the next one.
        for (const p of pages) {
          if (await asha.locator("[data-trick-winner]").count()) return 1;
          await move(p);
        }
        return asha.locator("[data-trick-winner]").count();
      },
      { timeout: 30_000, intervals: [300] },
    )
    .toBe(1);
  for (const p of pages) await expect(p.locator("[data-hand] button")).toHaveCount(9);
  await asha.screenshot({ path: test.info().outputPath("trick-won.png") });
  // The won trick is swept off the felt after a few seconds, so the next lead is obvious.
  await expect(asha.locator("[data-trick-winner]")).toHaveCount(0, { timeout: 8000 });

  // A fourth person can't watch: hands are secret.
  const dev = await phone(browser);
  await dev.goto(url);
  await dev.getByRole("textbox").fill("Dev");
  await dev.getByRole("button", { name: "Join room" }).click();
  await expect(dev.getByText("Can't join right now")).toBeVisible();
  await expect(dev.getByText(/can't be watched/)).toBeVisible();
});

test("one player against two computers plays rounds with pulls", async ({ browser }) => {
  test.setTimeout(150_000);
  const { pages } = await room(browser, ["Asha"]);
  const [asha] = pages as [Page];
  await asha.getByRole("button", { name: /^5-3-2/ }).click();
  for (let i = 0; i < 2; i++) await asha.getByRole("button", { name: "🤖 Add computer" }).click();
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

  // Play until someone pulls (round 2 nearly always starts with a pull). Waiting for
  // round 3 took too long against a real deployment, where computers think for a second
  // or two and each finished trick stays on the table for a moment.
  let popped = false;
  await expect
    .poll(
      async () => {
        // At the end of a round, the score card pops up once the last trick has shown.
        if (await asha.locator("[data-last-trick]").isVisible()) {
          await expect(asha.locator("[data-score-card]")).toBeVisible({ timeout: 8000 });
        }
        if (await asha.locator("[data-score-card]").isVisible()) {
          popped = true;
          await asha.getByRole("button", { name: "Close" }).click();
        }
        if (await asha.locator("[data-face-down]").isVisible()) return true;
        await move(asha);
        return false;
      },
      { timeout: 130_000, intervals: [250] },
    )
    .toBe(true);
  // The score card popped up by itself when round 1 ended.
  expect(popped).toBe(true);
  await asha.screenshot({ path: test.info().outputPath("pull.png") });
});

test("a first-time player gets the how-to-play cards", async ({ browser }) => {
  const ctx = await browser.newContext(test.info().project.use);
  const newbie = await ctx.newPage();
  await newbie.goto("/");
  await newbie.getByRole("textbox", { name: "Your name" }).fill("Asha");
  await newbie.getByRole("button", { name: "Create a room" }).click();
  await newbie.getByRole("button", { name: "How to play 5-3-2" }).click();
  const rules = newbie.getByRole("dialog", { name: "How to play 5-3-2" });
  await expect(rules.getByRole("heading", { name: "Win your tricks" })).toBeVisible();
  for (let i = 0; i < 5; i++) await rules.getByRole("button", { name: "Next" }).click();
  await expect(rules.getByRole("heading", { name: "Scoring" })).toBeVisible();
  await rules.getByRole("button", { name: "Back" }).click();
  await expect(rules.getByRole("heading", { name: "Extra tricks pay off" })).toBeVisible();
  await newbie.screenshot({ path: test.info().outputPath("rules.png") });
  await rules.getByRole("button", { name: "Next" }).click();
  await rules.getByRole("button", { name: "Let's play!" }).click();
  await expect(rules).toBeHidden();
});
