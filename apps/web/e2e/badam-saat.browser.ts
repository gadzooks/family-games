// Multi-device Badam Saat checks: three phones start a game, the 7♥ holder opens, everyone
// sees it on the table, Pass only shows when nothing fits, and nobody can join to watch.
// Run with `pnpm test:browser`.
import { type Browser, expect, type Locator, type Page, test } from "@playwright/test";

async function phone(browser: Browser): Promise<Page> {
  const ctx = await browser.newContext(test.info().project.use);
  await ctx.addInitScript(() => {
    // Skip the first-time "How to play" walkthrough, as a returning player would.
    localStorage.setItem("fg:rules-seen:badamsaat", "1");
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

/**
 * Double-tap a card in the fanned hand. Cards overlap, so tap the rank in its corner (the
 * part a finger can reach), not the middle of the card.
 */
async function doubleTap(card: Locator): Promise<void> {
  await card.locator(":scope > span > span").first().dblclick();
}

/** The page whose player holds 7♥ (they're told to start). */
async function opener(pages: Page[]): Promise<Page> {
  const starts = (p: Page) => p.getByText("You start with 7♥!");
  await expect
    .poll(async () => {
      for (const p of pages) if (await starts(p).isVisible()) return true;
      return false;
    })
    .toBe(true);
  for (const p of pages) if (await starts(p).isVisible()) return p;
  throw new Error("nobody holds 7♥");
}

test("three players open the round, must play if they can, and keep watchers out", async ({
  browser,
}) => {
  const { pages, url } = await room(browser, ["Asha", "Ravi", "Kiran"]);
  const [asha] = pages as [Page, Page, Page];
  await asha.getByRole("button", { name: /^Badam Saat/ }).click();
  await asha.getByRole("button", { name: "Start game" }).click();

  // Everyone has 17 cards (one K or A is out with 3 players), and the table is closed.
  for (const p of pages) {
    await expect(p.locator("[data-hand] button")).toHaveCount(17);
    await expect(p.getByText("1 card out")).toBeVisible();
  }

  // The 7♥ holder double-taps it (no confirm step), and it lands on everyone's table.
  const first = await opener(pages);
  await doubleTap(first.getByRole("button", { name: "7 of hearts, playable" }));
  for (const p of pages) {
    await expect(p.locator('[data-lane="H"] [data-card="H7"]')).toBeVisible();
  }
  await expect(first.locator("[data-hand] button")).toHaveCount(16);

  // Whoever's turn it is gets Pass only if nothing in their hand fits.
  await expect
    .poll(async () => {
      for (const p of pages) if (await p.getByText("Your turn").isVisible()) return true;
      return false;
    })
    .toBe(true);
  for (const p of pages) {
    if (!(await p.getByText("Your turn").isVisible())) continue;
    const fits = await p.locator('[data-hand] button[aria-label$="playable"]').count();
    await expect(p.getByRole("button", { name: "Pass" })).toHaveCount(fits > 0 ? 0 : 1);
  }

  // A fourth person can't join to watch while the hands are secret.
  const dev = await phone(browser);
  await dev.goto(url);
  await dev.getByRole("textbox").fill("Dev");
  await dev.getByRole("button", { name: "Join room" }).click();
  await expect(dev.getByText("Can't join right now")).toBeVisible();
  await expect(dev.getByText(/can't be watched/)).toBeVisible();
});

test("one player against two computers: the bots take their turns", async ({ browser }) => {
  test.setTimeout(90_000);
  const { pages } = await room(browser, ["Asha"]);
  const [asha] = pages as [Page];
  await asha.getByRole("button", { name: /^Badam Saat/ }).click();
  for (let i = 0; i < 2; i++) await asha.getByRole("button", { name: "🤖 Add computer" }).click();
  await expect(asha.getByText("Robo Raju")).toBeVisible();
  await expect(asha.getByRole("button", { name: "Remove Chip" })).toBeVisible();
  // A third computer would still fit (Badam Saat seats 4), a fourth would not.
  await asha.getByRole("button", { name: "🤖 Add computer" }).click();
  await expect(asha.getByRole("button", { name: "🤖 Add computer" })).toBeDisabled();
  await asha.getByRole("button", { name: "Remove Bolt" }).click();
  await expect(asha.getByRole("button", { name: "🤖 Add computer" })).toBeEnabled();
  await asha.getByRole("button", { name: "Start game" }).click();

  // Asha double-taps a card (or passes) whenever it's her turn, until both computers have
  // put cards down too.
  const left = async (bot: string) =>
    Number((await asha.locator(`[data-seat][title="${bot}"]`).textContent())?.match(/\d+/)?.[0]);
  await expect
    .poll(
      async () => {
        const bar = asha.locator("[data-action-bar]");
        if (/Your move/.test((await bar.textContent()) ?? "")) {
          const card = asha.locator('[data-hand] button[aria-label$="playable"]').first();
          if (await card.count()) await doubleTap(card);
          else await asha.getByRole("button", { name: "Pass" }).click({ timeout: 2000 });
        }
        return Math.max(await left("Robo Raju"), await left("Chip"));
      },
      { timeout: 60_000, intervals: [500] },
    )
    .toBeLessThan(17);

  // Names stay off the table: the room's name chips are hidden while playing.
  await expect(asha.getByText("(you)")).toBeHidden();

  // A stack beside a 7 opens into the whole suit, to see who played what, and closes.
  const stack = asha.locator("[data-stack]").first();
  await expect(stack).toBeVisible();
  await stack.click();
  await expect(asha.getByText("The dot shows who played each card")).toBeVisible();
  await asha.getByRole("button", { name: "Close ✕" }).click();
  await expect(asha.getByText("The dot shows who played each card")).toBeHidden();
});
