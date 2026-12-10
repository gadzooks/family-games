// Shared helpers for the browser tests. Not a test file itself (Playwright only runs
// *.browser.ts). See docs/TESTING.md for what belongs in a browser test.
import { type Browser, expect, type Locator, type Page, test } from "@playwright/test";

export interface PhoneOptions {
  /** Game ids whose first-time "How to play" walkthrough is skipped, as a returning player. */
  seen?: string[];
  /** Fast computers: bots hurry when every person at the table has this on. */
  fast?: boolean;
}

/** A separate browser context per player: its own localStorage, like a separate phone. */
export async function phone(browser: Browser, { seen = [], fast = false }: PhoneOptions = {}) {
  const ctx = await browser.newContext(test.info().project.use);
  await ctx.addInitScript(
    ({ seen, fast }) => {
      for (const id of seen) localStorage.setItem(`fg:rules-seen:${id}`, "1");
      if (fast) localStorage.setItem("fg:fast-bots", "1");
    },
    { seen, fast },
  );
  return ctx.newPage();
}

/**
 * The first name creates a room; the others join by link, all at once. Pages come back in
 * name order (seat order among the guests may differ, so tests find roles on screen).
 */
export async function room(
  browser: Browser,
  names: string[],
  options: PhoneOptions = {},
): Promise<{ pages: Page[]; url: string }> {
  const pages = await Promise.all(names.map(() => phone(browser, options)));
  const [host, ...rest] = pages as [Page, ...Page[]];
  await host.goto("/");
  await host.getByRole("textbox", { name: "Your name" }).fill(names[0] as string);
  await host.getByRole("button", { name: "Create a room" }).click();
  await host.waitForURL(/\/room\/[A-Z]{4}$/);
  const url = host.url();
  await Promise.all(
    rest.map(async (p, i) => {
      await p.goto(url);
      await p.getByRole("textbox").fill(names[i + 1] as string);
      await p.getByRole("button", { name: "Join room" }).click();
      await expect(p.getByText(`Waiting for ${names[0]} to start`)).toBeVisible();
    }),
  );
  return { pages, url };
}

/** Double-tap a card in the fanned hand, on its corner rank (the part a finger can reach). */
export async function doubleTap(card: Locator): Promise<void> {
  await card.locator(":scope > span > span").first().dblclick();
}

/** "Solo play" from the home page: a fresh room with computers, already playing `gameId`. */
export async function playNow(
  browser: Browser,
  gameId: string,
  options: PhoneOptions = {},
): Promise<Page> {
  const p = await phone(browser, options);
  await p.goto("/");
  await p.locator(`[data-game-tile=${gameId}]`).click();
  await p.getByRole("textbox", { name: "Your name for this game" }).fill("Asha");
  await p.getByRole("button", { name: /^Solo play/ }).click();
  await p.locator("[data-level=easy]").click();
  await p.waitForURL(/\/room\/[A-Z]{4}$/);
  return p;
}
