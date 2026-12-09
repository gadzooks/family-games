// Multi-device Saripat checks. Run with `pnpm test:browser`.
import { type Browser, expect, type Page, test } from "@playwright/test";

async function phone(browser: Browser): Promise<Page> {
  const ctx = await browser.newContext(test.info().project.use);
  // Skip the first-time "How to play" walkthrough, as a returning player would.
  await ctx.addInitScript(() => localStorage.setItem("fg:rules-seen:saripat", "1"));
  return ctx.newPage();
}

/** Whatever this phone can do right now (roll, or move the first glowing token). */
async function act(p: Page): Promise<boolean> {
  const roll = p.getByRole("button", { name: "Roll", exact: true });
  if (await roll.isVisible()) {
    await roll.click();
    return true;
  }
  const token = p.locator("[data-movable]").first();
  if (await token.count()) {
    await token.click();
    return true;
  }
  return false;
}

/** Tokens out on the track, as each phone describes them (owner:token → where). */
const onTrack = (p: Page) =>
  p.locator("[data-token]").evaluateAll((els) =>
    els
      .map((e) => `${e.getAttribute("data-token")} ${e.getAttribute("aria-label")?.split(", ")[1]}`)
      .filter((s) => /steps along/.test(s))
      .sort(),
  );

test("two phones set house rules, roll, bring tokens in and see the same board", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const [asha, ravi] = (await Promise.all([phone(browser), phone(browser)])) as [Page, Page];
  await asha.goto("/");
  await asha.getByRole("textbox", { name: "Your name" }).fill("Asha");
  await asha.getByRole("button", { name: "Create a room" }).click();
  await asha.waitForURL(/\/room\/[A-Z]{4}$/);
  await ravi.goto(asha.url());
  await ravi.getByRole("textbox").fill("Ravi");
  await ravi.getByRole("button", { name: "Join room" }).click();
  await expect(ravi.getByText("Waiting for Asha to start")).toBeVisible();

  // The host picks Saripat and sees its house rules; Quick start is on to begin with.
  await asha.locator('[data-game-panel="saripat"]').click();
  const quick = asha.getByRole("switch", { name: "Quick start" });
  await expect(quick).toHaveAttribute("aria-checked", "true");
  // Partners needs four players, so it isn't offered to two.
  await expect(asha.getByRole("switch", { name: "Partners" })).toHaveCount(0);
  const must = asha.getByRole("switch", { name: "Must capture" });
  await must.click();
  await expect(must).toHaveAttribute("aria-checked", "true");
  await must.click(); // and back off: it would only slow this test down
  await asha.getByRole("button", { name: "Start game" }).click();

  for (const p of [asha, ravi]) await expect(p.locator("[data-saripat-board]")).toBeVisible();
  await expect(asha.getByText("Your roll")).toBeVisible();
  await expect(ravi.getByText("Asha's roll…")).toBeVisible();
  // Twelve ✕ squares, four tokens each waiting in their corners.
  await expect(asha.locator("[data-safe]")).toHaveCount(12);
  await expect(asha.locator('[data-token][aria-label$="waiting"]')).toHaveCount(8);

  // Play until both players have a token out on the track (a 6 brings one in).
  await expect(async () => {
    for (const p of [asha, ravi]) await act(p);
    const owners = new Set(
      (await asha
        .locator("[data-token]")
        .evaluateAll((els) =>
          els
            .filter((e) => /steps along/.test(e.getAttribute("aria-label") ?? ""))
            .map((e) => e.getAttribute("data-token")?.split(":")[0]),
        )) as string[],
    );
    expect(owners.size).toBe(2);
  }).toPass({ timeout: 90_000, intervals: [400] });

  // Both phones agree on where everything is (once neither is mid-move).
  await expect(async () => {
    expect(await onTrack(ravi)).toEqual(await onTrack(asha));
  }).toPass({ timeout: 5_000 });
  await expect(asha.getByText(/rolled \d and \d/).first()).toBeVisible();
});

test("Play now starts Saripat against three computers", async ({ browser }) => {
  const p = await phone(browser);
  await p.goto("/");
  await p.getByRole("button", { name: "Play Saripat" }).click();
  await p.getByRole("textbox", { name: "Your name for this game" }).fill("Asha");
  await p.getByRole("button", { name: /^Play now/ }).click();
  await p.locator("[data-level=medium]").click();
  await expect(p.locator("[data-saripat-board]")).toBeVisible();
  await expect(p.locator("[data-token]")).toHaveCount(16);
  await expect(p.getByText("Your roll")).toBeVisible();
});
