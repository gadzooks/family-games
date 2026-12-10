// The browser suite: one functional check per game, on real screens against the real
// server. A game starts, a real tap makes a move, and the move comes back from the server
// (to the other phones, where there are any). Everything else is tested below the browser
// (see docs/TESTING.md): rules and bots in packages/games, whole games in room.test.ts,
// sync, secrets and reconnects in apps/server/e2e, screens in the *.test.tsx files.
import { expect, type Page, test } from "@playwright/test";
import { doubleTap, playNow, room } from "./helpers";

const cards = (p: Page) => p.locator("[data-hand] button");

/** The host taps a game in the room and picks Play now (everyone here fits: no computers). */
async function startGame(host: Page, gameId: string) {
  await host.locator(`[data-game-panel="${gameId}"]`).click();
  await host
    .getByRole("dialog")
    .getByRole("button", { name: /^Play now/ })
    .click();
}

/**
 * Against computers: choose trumps if asked, then double-tap a playable card once it's our
 * turn. Done when our hand is down to `left` cards (the server took the card).
 */
async function playOneCard(p: Page, left: number) {
  await expect(async () => {
    const choice = p.locator("[data-trump-choice]").first();
    if (await choice.isVisible()) {
      await choice.click();
      const yes = p.getByRole("button", { name: /^Yes, / }); // 5-3-2 asks first
      if (await yes.isVisible()) await yes.click();
    }
    const card = p.locator('[data-hand] button[aria-label$="playable"]').first();
    if ((await cards(p).count()) > left && (await card.count())) await doubleTap(card);
    await expect(cards(p)).toHaveCount(left, { timeout: 1000 });
  }).toPass({ timeout: 20_000, intervals: [300] });
}

test("Qwixx: a roll on one phone shows on the other, and a reload keeps the seat", async ({
  browser,
}) => {
  const { pages } = await room(browser, ["Asha", "Ravi"], { seen: ["qwixx"] });
  const [asha, ravi] = pages as [Page, Page];
  await startGame(asha, "qwixx");
  await asha.getByRole("button", { name: /Roll the dice/ }).click();
  await expect(ravi.getByText(/White dice: \d+/)).toBeVisible();

  await ravi.reload();
  await expect(ravi.getByText("Your sheet")).toBeVisible();
  await expect(ravi.getByText(/White dice: \d+/)).toBeVisible();
});

test("Badam Saat: the 7♥ played on one phone opens the round on all three", async ({ browser }) => {
  const { pages } = await room(browser, ["Asha", "Ravi", "Kiran"], { seen: ["badamsaat"] });
  const [asha] = pages as [Page, Page, Page];
  await startGame(asha, "badamsaat");

  let opener: Page | undefined;
  await expect(async () => {
    for (const p of pages) if (await p.getByText("You start with 7♥!").isVisible()) opener = p;
    expect(opener).toBeDefined();
  }).toPass();
  await doubleTap((opener as Page).getByRole("button", { name: "7 of hearts, playable" }));
  for (const p of pages) await expect(p.locator('[data-lane="H"] [data-card="H7"]')).toBeVisible();
});

test("5-3-2: Solo play with computers, make trumps and play a card", async ({ browser }) => {
  const asha = await playNow(browser, "fivethreetwo", { seen: ["fivethreetwo"], fast: true });
  await expect(cards(asha).first()).toBeVisible();
  await playOneCard(asha, 9); // 10 cards once trumps are made
});

test("Mendicot: Solo play with computers, and play a card", async ({ browser }) => {
  const asha = await playNow(browser, "mendicot", { seen: ["mendicot"], fast: true });
  await expect(cards(asha).first()).toBeVisible();
  await playOneCard(asha, 12); // 13 cards once trumps are made
});

test("Connect 5: a chip placed on one phone shows on the other", async ({ browser }) => {
  const { pages } = await room(browser, ["Asha", "Ravi"], { seen: ["connectfive"] });
  const [asha, ravi] = pages as [Page, Page];
  await startGame(asha, "connectfive");

  await expect(asha.locator("[data-action-bar]")).toContainText("Your turn");
  await asha.locator('[data-hand] button[aria-label$="playable"]').first().click();
  const cell = asha.locator("[data-cell][data-lit]").first();
  const where = await cell.getAttribute("data-cell");
  await cell.click();
  await expect(ravi.locator(`[data-cell="${where}"]`)).toHaveAttribute("data-chip", /.+/);
});

test("Saripat: Solo play with computers, and roll", async ({ browser }) => {
  const asha = await playNow(browser, "saripat", { seen: ["saripat"] });
  await asha.getByRole("button", { name: "Roll", exact: true }).click();
  await expect(asha.getByText(/rolled \d and \d/).first()).toBeVisible();
});
