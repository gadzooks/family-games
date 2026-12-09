// Quick play (Settings), keyboard shortcuts, the start-of-game show, and the home page's
// "Back to <game>".
// Run with `pnpm test:browser`.
import { type Browser, expect, type Page, test } from "@playwright/test";

/** A phone that has seen the walkthroughs; `quick` turns Quick play on. */
async function phone(browser: Browser, quick = false): Promise<Page> {
  const ctx = await browser.newContext(test.info().project.use);
  await ctx.addInitScript((quick) => {
    for (const id of ["qwixx", "badamsaat"]) localStorage.setItem(`fg:rules-seen:${id}`, "1");
    if (quick) localStorage.setItem("fg:quick-play", "1");
  }, quick);
  return ctx.newPage();
}

/** `host` creates a room and the others join by link. */
async function room(pages: [Page, string][]): Promise<string> {
  const [[host, hostName], ...rest] = pages as [[Page, string], ...[Page, string][]];
  await host.goto("/");
  await host.getByRole("textbox", { name: "Your name" }).fill(hostName);
  await host.getByRole("button", { name: "Create a room" }).click();
  await host.waitForURL(/\/room\/[A-Z]{4}$/);
  const url = host.url();
  for (const [p, name] of rest) {
    await p.goto(url);
    await p.getByRole("textbox").fill(name);
    await p.getByRole("button", { name: "Join room" }).click();
    await expect(p.getByText(`Waiting for ${hostName} to start`)).toBeVisible();
  }
  return url.slice(-4);
}

const mySheet = (p: Page) => p.locator('[data-sheet="mine"]');

test("Quick play rolls the dice by itself and crosses off on one tap", async ({ browser }) => {
  const asha = await phone(browser, true);
  const ravi = await phone(browser);
  await room([
    [asha, "Asha"],
    [ravi, "Ravi"],
  ]);
  await asha.getByRole("button", { name: /^Qwixx/ }).click();
  await asha.getByRole("button", { name: "Start game" }).click();

  // Nobody presses Roll: Asha's phone rolls for her.
  await expect(ravi.locator("[data-dice]")).toHaveAttribute("data-dice", "rolled", {
    timeout: 15_000,
  });
  const text = await asha.getByText(/White dice: \d+/).textContent();
  const sum = Number(text?.match(/\d+/)?.[0]);

  // One tap crosses off, with no Confirm step.
  await mySheet(asha)
    .getByRole("button", { name: `red ${sum}, available` })
    .click();
  await expect(mySheet(asha).getByRole("button", { name: `red ${sum}, crossed` })).toBeVisible();

  // Ravi (Quick play off) still gets the tap-then-confirm bar.
  await mySheet(ravi)
    .getByRole("button", { name: `blue ${sum}, available` })
    .click();
  await expect(ravi.getByText(`Cross off ${sum} in blue?`)).toBeVisible();
});

test("keys: R rolls, → picks a box, Enter crosses it, H shows the shortcuts", async ({
  browser,
}) => {
  const asha = await phone(browser);
  const ravi = await phone(browser);
  await room([
    [asha, "Asha"],
    [ravi, "Ravi"],
  ]);
  await asha.getByRole("button", { name: /^Qwixx/ }).click();
  await asha.getByRole("button", { name: "Start game" }).click();
  await expect(asha.getByRole("button", { name: /Roll the dice/ })).toBeVisible();

  await asha.keyboard.press("r");
  await expect(asha.locator("[data-dice]")).toHaveAttribute("data-dice", "rolled", {
    timeout: 15_000,
  });
  await asha.keyboard.press("ArrowRight");
  const picked = mySheet(asha).locator('button[aria-pressed="true"]');
  await expect(picked).toHaveCount(1);
  const label = (await picked.getAttribute("aria-label")) ?? "";
  await asha.keyboard.press("Enter");
  await expect(
    mySheet(asha).getByRole("button", { name: label.replace("available", "crossed") }),
  ).toBeVisible();

  await asha.keyboard.press("h");
  const help = asha.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(help).toBeVisible();
  await expect(help.getByText("Roll the dice")).toBeVisible();
  await asha.keyboard.press("Escape");
  await expect(help).toBeHidden();
});

test("Quick play plays a Badam Saat card on one tap", async ({ browser }) => {
  const pages = await Promise.all([1, 2, 3].map(() => phone(browser, true)));
  await room(pages.map((p, i) => [p, ["Asha", "Ravi", "Kiran"][i] as string]));
  const [asha] = pages as [Page];
  await asha.getByRole("button", { name: /^Badam Saat/ }).click();
  await asha.getByRole("button", { name: "Start game" }).click();

  // Whoever holds 7♥ taps it once.
  let opener: Page | undefined;
  await expect
    .poll(async () => {
      for (const p of pages) if (await p.getByText("You start with 7♥!").isVisible()) opener = p;
      return !!opener;
    })
    .toBe(true);
  const seven = (opener as Page).getByRole("button", { name: "7 of hearts, playable" });
  await seven.locator(":scope > span > span").first().click();
  for (const p of pages) {
    await expect(p.locator('[data-lane="H"] [data-card="H7"]')).toBeVisible();
  }
});

test("a new game opens with the same show on every phone, but not on a reload", async ({
  browser,
}) => {
  const asha = await phone(browser);
  const ravi = await phone(browser);
  // Automated browsers skip the show unless asked for it.
  for (const p of [asha, ravi]) {
    await p.context().addInitScript(() => localStorage.setItem("fg:intros", "1"));
  }
  await room([
    [asha, "Asha"],
    [ravi, "Ravi"],
  ]);
  await asha.getByRole("button", { name: /^Qwixx/ }).click();
  await asha.getByRole("button", { name: "Start game" }).click();

  const intro = (p: Page) => p.locator("[data-game-intro]");
  // Checked while the show is still up (it lasts 3.4 s): the same one on both phones, and
  // it never takes a tap.
  const show = await intro(asha).getAttribute("data-game-intro");
  expect(show).toBeTruthy();
  await expect(intro(ravi)).toHaveAttribute("data-game-intro", show ?? "");
  await expect(intro(asha)).toHaveCSS("pointer-events", "none");
  // It's gone after a few seconds.
  await expect(intro(asha)).toHaveCount(0, { timeout: 6000 });

  // Rejoining a game in progress goes straight to the board.
  await ravi.reload();
  await expect(ravi.locator('[data-sheet="mine"]')).toBeVisible();
  await ravi.waitForTimeout(500);
  await expect(intro(ravi)).toHaveCount(0);
});

test("home says which game the last room was playing", async ({ browser }) => {
  const asha = await phone(browser);
  const ravi = await phone(browser);
  const code = await room([
    [asha, "Asha"],
    [ravi, "Ravi"],
  ]);
  await asha.getByRole("button", { name: /^Qwixx/ }).click();
  await asha.getByRole("button", { name: "Start game" }).click();
  await expect(asha.getByRole("button", { name: /Roll the dice/ })).toBeVisible();

  await asha.getByRole("link", { name: "← Games" }).click();
  const back = asha.getByRole("link", { name: /Back to Qwixx/ });
  await expect(back).toBeVisible();
  await expect(back).toContainText(`room ${code}`);
  await back.click();
  await expect(asha).toHaveURL(new RegExp(`/room/${code}$`));
});
