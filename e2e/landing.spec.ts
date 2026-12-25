import { expect, test } from "@playwright/test";

// The page at the address of the site, and the ways from it into the app and back.
const drawn = (p: import("@playwright/test").Page) => p.waitForFunction(() => document.querySelector("#field")!.classList.contains("on") || document.body.classList.contains("no3d"));

test("the site opens on the landing page, and every way into the app works", async ({ page, baseURL }) => {
  test.setTimeout(120_000); const errors: string[] = [], outside: string[] = []; page.on("pageerror", (e) => errors.push(String(e))); page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); }); page.on("request", (r) => { if (!r.url().startsWith(baseURL!) && !/^(data|blob):/.test(r.url())) outside.push(r.url()); });
  await page.goto("/"); await expect(page.getByRole("heading", { level: 1, name: "Go back to any moment" })).toBeVisible(); await drawn(page);
  await page.getByRole("banner").getByRole("link", { name: "Open the app" }).click(); await expect(page).toHaveURL(/\/repositories$/); await expect(page.getByTestId("repos")).toBeVisible();
  await page.goBack(); await expect(page.locator("#title")).toBeVisible(); await page.getByRole("main").getByRole("link", { name: "Open your repositories" }).first().click(); await expect(page).toHaveURL(/\/repositories$/);
  await page.getByRole("link", { name: "GitTimeMachine, start page" }).click(); await expect(page.locator("#title")).toBeVisible();
  const first = page.locator("#repos a").first(), name = await first.locator("strong").innerText(); await first.click(); await expect(page).toHaveURL(/\/r\/[^/]+\/overview$/); await expect(page.getByRole("banner")).toContainText(name);
  await page.getByRole("link", { name: "GitTimeMachine, all repositories" }).click(); await expect(page).toHaveURL(/\/repositories$/); await page.keyboard.press("Control+k"); await page.getByRole("combobox", { name: "Search" }).fill("start page"); await page.keyboard.press("Enter"); await expect(page.locator("#title")).toBeVisible();
  expect(errors).toEqual([]); expect(outside).toEqual([]);
});

test("the landing page travels, deletes and brings back", async ({ page }) => {
  test.setTimeout(120_000); await page.goto("/"); await drawn(page); await page.locator("#when").focus(); await page.keyboard.press("Home"); await expect(page.locator("#date")).toHaveText("7 April 2005", { timeout: 20_000 }); await expect(page.getByRole("heading", { name: "The first commit of Git" })).toBeVisible();
  await page.locator("#recover").evaluate((e) => e.scrollIntoView()); const b = page.locator("#bring"); await expect(b).toHaveText("Bring it back", { timeout: 20_000 }); await b.click(); await expect(page.locator("#h-recover")).toHaveText("Here it is again", { timeout: 20_000 });
  await page.locator("#graph").evaluate((e) => e.scrollIntoView()); await expect.poll(() => page.evaluate(() => (window as unknown as { GTMPage: { graph(): { size(): number } | null } }).GTMPage.graph()?.size() ?? 0), { timeout: 30_000 }).toBe(38);
});

test("a replay starts even when the first frame is older than the press", async ({ page, request }) => {
  // Browsers may hand the first frame a time from just before the press. The replay once stopped for good when they did.
  await page.addInitScript(() => { const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (f) => raf((t) => f(t - 30)); });
  const id = (await (await request.get("/api/repos")).json()).find((r: { name: string }) => r.name === "fixture-orrery").id, errors: string[] = []; page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`/r/${id}/theater`); const t = page.getByTestId("theater"); await expect(t).toHaveAttribute("data-pos", "0"); await page.getByLabel("Speed").selectOption("16"); await page.getByRole("button", { name: "Play" }).click(); await expect(t).toHaveAttribute("data-pos", "24", { timeout: 10_000 });
  await page.goto("/repositories"); await expect(page.getByTestId("repos")).toBeVisible(); await page.waitForTimeout(1500); expect(errors).toEqual([]);
});

test("clearing the filters of the 3D graph and typing at once keeps the old filter gone", async ({ page, request }) => {
  const id = (await (await request.get("/api/repos")).json()).find((r: { name: string }) => r.name === "fixture-orrery").id;
  await page.goto(`/r/${id}/observatory?path=README.md`); const note = page.getByTestId("scope-note"); await expect(note).toContainText("match"); await page.getByRole("button", { name: "Filter" }).click(); await expect(page.getByLabel("File path", { exact: true })).toHaveValue("README.md");
  // Both in one go, faster than any hand: this is where the cleared path used to come back.
  await page.evaluate(() => { [...document.querySelectorAll("button")].find((b) => b.textContent === "Clear")!.click(); const i = document.querySelector<HTMLInputElement>('input[aria-label="Message"]')!; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(i, "rust"); i.dispatchEvent(new Event("input", { bubbles: true })); });
  await expect(page).toHaveURL(/q=rust/); await page.waitForTimeout(700); await expect(page).not.toHaveURL(/path=/); await expect(page.getByLabel("File path", { exact: true })).toHaveValue(""); await expect(page.getByLabel("Message", { exact: true })).toHaveValue("rust");
});
