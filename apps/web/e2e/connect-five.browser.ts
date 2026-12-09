// Multi-device Connect 5 checks. Run with `pnpm test:browser`.
import { type Browser, expect, type Page, test } from "@playwright/test";

async function phone(browser: Browser, { fast = false } = {}): Promise<Page> {
  const ctx = await browser.newContext(test.info().project.use);
  await ctx.addInitScript((fast) => {
    // Skip the first-time "How to play" walkthrough, as a returning player would.
    localStorage.setItem("fg:rules-seen:connectfive", "1");
    if (fast) localStorage.setItem("fg:fast-bots", "1");
  }, fast);
  return ctx.newPage();
}

/** The first name creates a room; the others join by link. Pages come back in name order. */
async function room(browser: Browser, names: string[], fast = false) {
  const pages = await Promise.all(names.map(() => phone(browser, { fast })));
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
 * Whatever this phone is asked to do, do the simplest thing: swap or pass when that's all
 * there is, else pick the first playable card and tap its first glowing space.
 * Returns false when it isn't this phone's turn.
 */
async function move(p: Page): Promise<boolean> {
  const bar = p.locator("[data-action-bar]");
  if (!/Your move/.test((await bar.textContent()) ?? "")) return false;
  for (const name of ["Swap it", "Pass"]) {
    const b = bar.getByRole("button", { name });
    if (await b.isVisible()) {
      await b.click();
      return true;
    }
  }
  const card = p.locator('[data-hand] button[aria-label$="playable"]').first();
  if (!(await card.count())) return false;
  if (!(await p.locator("[data-cell][data-lit]").count())) await card.click();
  const cell = p.locator("[data-cell][data-lit]").first();
  if (!(await cell.count())) return false;
  await cell.click();
  return true;
}

/**
 * Use a Jack if this phone holds one and it's their turn, checking what it does: a wild
 * lights every open space, a one-eyed Jack lifts a chip. Returns which was used, if any.
 */
async function tryJack(p: Page): Promise<"wild" | "lift" | null> {
  const bar = p.locator("[data-action-bar]");
  if (!/Your turn/.test((await bar.textContent()) ?? "")) return null;
  const wild = p.locator('[data-hand] button[aria-label*="(wild)"][aria-label$="playable"]');
  if (await wild.count()) {
    await wild.first().click();
    const open = await p.locator("[data-cell]:not([data-chip])").count();
    // Every open space but the four corners.
    await expect(p.locator("[data-cell][data-lit]")).toHaveCount(open - 4);
    await p.locator("[data-cell][data-lit]").first().click();
    return "wild";
  }
  const lift = p.locator('[data-hand] button[aria-label*="removes"][aria-label$="playable"]');
  if (await lift.count()) {
    const before = await p.locator("[data-cell][data-chip]").count();
    await lift.first().click();
    await expect(bar).toContainText("Tap a chip");
    await p.locator("[data-cell][data-lit]").first().click();
    await expect(p.locator("[data-cell][data-chip]")).toHaveCount(before - 1);
    return "lift";
  }
  return null;
}

const chips = (p: Page) =>
  p
    .locator("[data-cell][data-chip]")
    .evaluateAll((els) =>
      els.map((e) => `${e.getAttribute("data-cell")}:${e.getAttribute("data-chip")}`),
    );

test("two phones take turns covering spaces, and watchers are kept out", async ({ browser }) => {
  const { pages, url } = await room(browser, ["Asha", "Ravi"]);
  const [asha, ravi] = pages as [Page, Page];
  await asha.locator('[data-game-panel="connectfive"]').click();
  await asha.getByRole("button", { name: "Start game" }).click();

  for (const p of pages) {
    await expect(p.locator("[data-c5-board]")).toBeVisible();
    await expect(p.locator("[data-cell]")).toHaveCount(100);
    await expect(p.locator("[data-hand] button")).toHaveCount(7);
  }
  await expect(asha.locator("[data-action-bar]")).toContainText("Your turn");
  await expect(ravi.locator("[data-action-bar]")).toContainText("Asha's turn");

  // Asha picks a card: its spaces glow (two, or every open one for a wild Jack).
  const card = asha.locator('[data-hand] button[aria-label$="playable"]').first();
  await card.click();
  const lit = await asha.locator("[data-cell][data-lit]").count();
  expect(lit).toBeGreaterThanOrEqual(1);
  await asha.locator("[data-cell][data-lit]").first().click();
  await expect(asha.locator("[data-cell][data-chip]")).toHaveCount(1);
  await expect(ravi.locator("[data-cell][data-chip]")).toHaveCount(1);
  await expect(ravi.locator("[data-action-bar]")).toContainText("Your turn");
  await expect(asha.locator("[data-hand] button")).toHaveCount(7); // drew back up

  // A few more turns each; both phones always agree on the board.
  for (let turn = 0; turn < 6; turn++) {
    const p = turn % 2 ? asha : ravi;
    await expect.poll(() => move(p), { timeout: 10_000 }).toBe(true);
    await expect(async () => expect(await chips(ravi)).toEqual(await chips(asha))).toPass();
  }
  // Most turns add a chip; a dead-card swap adds none and a one-eyed Jack lifts one.
  expect((await chips(asha)).length).toBeGreaterThanOrEqual(3);

  // A third person can't watch: hands are secret.
  const eve = await phone(browser);
  await eve.goto(url);
  await eve.getByRole("textbox").fill("Eve");
  await eve.getByRole("button", { name: "Join room" }).click();
  await expect(eve.getByText("Can't join right now")).toBeVisible();
});

test("five players can't start; the lobby says which counts work", async ({ browser }) => {
  const { pages } = await room(browser, ["Asha"]);
  const [asha] = pages as [Page];
  await asha.locator('[data-game-panel="connectfive"]').click();
  await expect(asha.locator('[data-game-panel="connectfive"]')).toContainText("2–4 or 6p");
  for (let i = 0; i < 4; i++) await asha.getByRole("button", { name: "🤖 Add computer" }).click();
  await expect(asha.getByText("needs 2–4 or 6 players online (5 now)")).toBeVisible();
  await expect(asha.getByRole("button", { name: "Start game" })).toBeDisabled();
});

test("one player and three computers play a team game to the end", async ({ browser }) => {
  test.setTimeout(240_000);
  const { pages } = await room(browser, ["Asha"], true);
  const [asha] = pages as [Page];
  await asha.locator('[data-game-panel="connectfive"]').click();
  for (let i = 0; i < 3; i++) await asha.getByRole("button", { name: "🤖 Add computer" }).click();
  await asha.getByRole("button", { name: "Start game" }).click();

  // Everything fits on one phone screen during play: board, action bar, hand and dock.
  await expect(asha.locator("[data-hand] button").first()).toBeVisible();
  await expect(asha.locator("[data-team]")).toHaveCount(2);
  const vh = asha.viewportSize()?.height ?? 0;
  for (const sel of ["[data-c5-board]", "[data-action-bar]", "[data-hand]", "[data-dock]"]) {
    const box = await asha.locator(sel).boundingBox();
    expect(box && box.y + box.height <= vh + 1, `${sel} fits`).toBe(true);
  }
  expect(await asha.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  // Nothing to scroll: the header stays in view too.
  expect(await asha.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1)).toBe(
    true,
  );
  await asha.screenshot({ path: test.info().outputPath("start.png") });

  // Deals are random, so the Jacks are tried whenever Asha happens to hold one.
  const used = new Set<string>();
  let shot = false;
  await expect
    .poll(
      async () => {
        if (!shot && (await asha.locator("[data-cell][data-chip]").count()) >= 16) {
          shot = true;
          await asha.screenshot({ path: test.info().outputPath("middle.png") });
        }
        const jack = used.size < 2 ? await tryJack(asha) : null;
        if (jack) used.add(jack);
        else await move(asha);
        return asha.locator("[data-action-bar]").textContent();
      },
      { timeout: 220_000, intervals: [150] },
    )
    .toMatch(/win/);
  await expect(asha.locator("[data-line]").first()).toBeAttached();
  await asha.screenshot({ path: test.info().outputPath("end.png") });
  test
    .info()
    .annotations.push({ type: "jacks used", description: [...used].join(", ") || "none dealt" });
});

test("a first-time player gets the how-to-play cards", async ({ browser }) => {
  const ctx = await browser.newContext(test.info().project.use);
  const newbie = await ctx.newPage();
  await newbie.goto("/");
  await newbie.getByRole("textbox", { name: "Your name" }).fill("Asha");
  await newbie.getByRole("button", { name: "Create a room" }).click();
  await newbie.getByRole("button", { name: "How to play Connect 5" }).click();
  const rules = newbie.getByRole("dialog", { name: "How to play Connect 5" });
  await expect(rules.getByRole("heading", { name: "Cards to chips" })).toBeVisible();
  for (let i = 0; i < 2; i++) await rules.getByRole("button", { name: "Next" }).click();
  await expect(rules.getByRole("heading", { name: "The Jacks" })).toBeVisible();
  await newbie.screenshot({ path: test.info().outputPath("rules.png") });
  await rules.getByRole("button", { name: "Next" }).click();
  await rules.getByRole("button", { name: "Let's play!" }).click();
  await expect(rules).toBeHidden();
});
