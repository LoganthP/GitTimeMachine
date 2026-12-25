import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const W = join(import.meta.dirname, "work"), REPO = join(W, "repos/fixture-orrery"), REC = join(W, "recovered");
const git = (dir: string, ...a: string[]) => execFileSync("git", ["-c", "safe.directory=*", "-c", "core.quotepath=off", "-C", dir, ...a], { encoding: "utf8" }).trim();
const sha = (rev: string) => git(REPO, "rev-parse", `${rev}^{commit}`);
const RW = process.env.GTM_EXPECT_RW === "1";
let id = "";
const LOG = join(import.meta.dirname, "work/"+(process.env.GTM_LOG_NAME||"problems")+".log");
let deliberate = false;
const note = (t: string) => { if (!deliberate) appendFileSync(LOG, `${test.info().title}: ${t}\n`); };

test.beforeEach(async ({ page, request }) => {
  const trace=(entry:object)=>appendFileSync(join(W,"actions.jsonl"),JSON.stringify({test:test.info().title,at:Date.now(),view:new URL(page.url()).pathname,...entry})+"\n")
  page.on("console", m=>{if(m.text().startsWith("GTM_CLICK "))trace({click:m.text().slice(10)})})
  page.on("response", r=>{if(r.url().includes("/api/"))trace({method:r.request().method(),path:new URL(r.url()).pathname,status:r.status()})})
  await page.addInitScript(()=>document.addEventListener("click",event=>{
    const el=(event.target as Element)?.closest("button,a,select,summary,input,canvas,[role=button]") as HTMLElement|null
    if(el) console.debug("GTM_CLICK "+(el.ariaLabel||el.title||el.innerText||el.tagName).slice(0,90))
  },true))
  id = (await (await request.get("/api/repos")).json()).find((r: { name: string }) => r.name === "fixture-orrery")?.id ?? "";
  page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") note(m.text()); });
  page.on("pageerror", (e) => note(String(e)));
  page.on("response", (r) => { if (r.status() >= 500) note(`${r.status()} ${r.url()}`); });
});
const open = async (page: Page, view: string, name = id) => { await page.goto(`/r/${name}/${view}`); };
const position = (page: Page) => page.getByTestId("position");
const ids = async (page: Page) => Object.fromEntries((await (await page.request.get("/api/repos")).json()).map((r: { name: string; id: string }) => [r.name, r.id]));

test("health endpoint and security headers", async ({ request }) => {
  const r = await request.get("/api/health");
  expect(await r.json()).toMatchObject({ status: "ok" });
  expect(r.headers()["content-security-policy"]).toContain("default-src 'self'");
  expect((await request.post("/api/repos/sample")).status()).toBe(403);
});

test("imports a mounted repository", async ({ page }) => {
  await page.goto("/repositories");
  const row = page.locator("li", { hasText: "fixture-orrery" }).filter({ has: page.getByRole("button", { name: "Import" }) });
  if (await row.isVisible({ timeout: 4000 }).catch(() => false) || await row.waitFor({ timeout: 4000 }).then(() => true, () => false)) await row.getByRole("button", { name: "Import" }).click();
  else await page.getByTestId("repos").getByText("fixture-orrery", { exact: true }).click();
  await expect(page.getByRole("heading", { name: "fixture-orrery" })).toBeVisible({timeout:30000});
  for (const n of ["fixture-tangle", "fixture-bare.git", "fixture-empty", "fixture-shallow", "fixture-detached", "fixture-broken", "fixture-busy", "fixture-large", "fixture-ties"]) {
    const f = (await (await page.request.get("/api/discover")).json()).find((x: { name: string }) => x.name === n);
    const r = await page.request.post("/api/repos", { data: { key: f.key }, headers: { "X-GTM-Request": "1" } });
    expect(r.ok()).toBe(true);
  }
});

test("opens the sample, marked as sample data", async ({ page }) => {
  await page.goto("/repositories");
  const b = page.getByRole("button", { name: "Open the sample repository" });
  if (await b.waitFor({ timeout: 3000 }).then(() => true, () => false)) { await b.click(); await expect(page.getByText("Sample data", { exact: true })).toBeVisible(); }
  else await expect(page.getByTestId("repos").getByText(/^Sample data/)).toBeVisible();
});

test("overview figures equal git's, and each one leads somewhere", async ({ page }) => {
  await open(page, "overview");
  const k = page.getByTestId("kpis");
  const n = git(REPO, "rev-list", "--all", "--count");
  await expect(k.getByRole("button", { name: `${n} commits on` })).toBeVisible();
  await expect(k.getByRole("button", { name: `${git(REPO, "ls-tree", "-r", "--name-only", "HEAD").split("\n").length} files tracked` })).toBeVisible();
  const merges = git(REPO, "rev-list", "--all", "--merges", "--count");
  await k.getByRole("button", { name: `${merges} merges` }).click();
  await expect(page).toHaveURL(/type=merge/);
  await expect(page.getByText(`1 to ${merges} of ${merges} commits`)).toBeVisible();
  for (const [name, url] of [[/commits on/, /commits/], [/active branch/, /branches/], [/contributors?/, /overview/], [/signals?/, /health/], [/files tracked/, /files/], [/deleted files/, /tab=deleted/]] as const) { await open(page, "overview"); await k.getByRole("button", { name }).click(); await expect(page).toHaveURL(url); }
  await open(page, "overview");
  await page.getByRole("button", { name: /^2024-\d\d-\d\d: \d+ commit/ }).first().click();
  await expect(page).toHaveURL(/since=2024/);
});

test("every navigation item opens its view", async ({ page }) => {
  await open(page, "overview");
  const GROUPS = { Observe: ["Overview", "Chronoscope", "Theater"], Explore: ["Graph", "3D Observatory", "Constellation", "Branches", "Commits"], Investigate: ["Files", "Archaeology", "Impact", "Compare", "Since then"], Measure: ["Evolution", "Architecture", "Health"], Recover: ["Recovery"], Tell: ["Time capsules", "Storyboard", "Journey video", "Reports"] };
  const areas = page.getByRole("navigation", { name: "Areas" }), views = page.getByRole("navigation", { name: "Views" });
  for (const [g, vs] of Object.entries(GROUPS)) {
    await areas.getByRole("link", { name: g }).click();
    for (const v of vs) {
      await views.getByRole("link", { name: v, exact: true }).filter({ visible: true }).click();
      await expect(views.locator("[aria-current=page]").filter({ visible: true })).toHaveText(v);
      await expect(page.locator("main canvas:visible, main h1:visible, main table:visible, main [data-testid]:visible").first()).toBeVisible();
      await expect(page.getByRole("alert")).toHaveCount(0);
    }
  }
  await page.goBack();
  await expect(page).toHaveURL(/journey/);
});

test("time machine controls move through real commits", async ({ page }) => {
  await open(page, "time");
  const all = git(REPO, "rev-list", "--count", "main");
  await expect(position(page)).toHaveText(`Commit ${all} of ${all}`);
  await page.getByRole("button", { name: "First commit" }).click();
  await expect(page.getByTestId("headline")).toHaveText("Start the project");
  const st = page.getByTestId("strata");
  const root = git(REPO, "rev-list", "--max-parents=0", "main");
  await expect(st).toHaveAttribute("data-commit", root);
  await expect(st).toHaveAttribute("data-files", String(git(REPO, "ls-tree", "-r", "--name-only", root).split("\n").length));
  await page.getByRole("button", { name: "Next commit" }).click();
  await expect(position(page)).toHaveText(`Commit 2 of ${all}`);
  await page.keyboard.press("ArrowRight"); await expect(position(page)).toHaveText(`Commit 3 of ${all}`);
  await page.getByRole("button", { name: "Previous commit" }).click(); await expect(position(page)).toHaveText(`Commit 2 of ${all}`);
  await page.getByLabel("Position in history").fill("9"); await expect(position(page)).toHaveText(`Commit 10 of ${all}`);
  await page.getByLabel("Date", { exact: true }).fill("2024-05-20");
  await expect(page.getByTestId("headline")).toHaveText("Merge branch 'light-time'");
  await page.getByRole("button", { name: "Latest commit" }).click(); await expect(position(page)).toHaveText(`Commit ${all} of ${all}`);
  await page.getByLabel("First parents only").check();
  await expect(position(page)).toHaveText(new RegExp(`of ${git(REPO, "rev-list", "--first-parent", "--count", "main")}$`));
  await page.getByLabel("Branch", { exact: true }).selectOption("rust-core");
  await expect(page.getByTestId("headline")).toHaveText("test: circular orbit in Rust");
});

test("playback shows the actual tree of each commit", async ({ page }) => {
  await open(page, "time");
  await page.getByRole("button", { name: "First commit" }).click();
  await page.getByLabel("Speed").selectOption("8");
  await page.getByRole("button", { name: "Play" }).click();
  await expect(position(page)).toHaveText(/Commit 1\d of/, { timeout: 15_000 });
  await page.keyboard.press("Space");
  await expect(page.getByRole("button", { name: "Play" })).toBeVisible();
  const at = await position(page).textContent();
  await page.waitForTimeout(500);
  expect(await position(page).textContent()).toBe(at);
  const st = page.getByTestId("strata"), oid = new URL(page.url()).searchParams.get("at")!;
  await expect(st).toHaveAttribute("data-commit", oid);
  await expect(st).toHaveAttribute("data-files", String(git(REPO, "ls-tree", "-r", "--name-only", oid).split("\n").length));
  await page.getByLabel("Speed").selectOption("16");
  await page.getByRole("button", { name: "Play" }).click();
  const all = git(REPO, "rev-list", "--count", "main");
  await expect(position(page)).toHaveText(`Commit ${all} of ${all}`, { timeout: 20_000 });
  await expect(page.getByRole("button", { name: "Play" })).toBeVisible();
});

test("selecting a changed file shows its diff at that moment", async ({ page }) => {
  await open(page, `time?at=${sha("v0.1.0~1")}`);
  await page.getByLabel("Commit details").getByRole("button", { name: /legacy_julian/ }).first().click();
  await expect(page.getByLabel("Comparison").getByText("Julian dates, the long way round")).toBeVisible();
  await page.getByRole("button", { name: "Previous commit" }).click();
  await expect(page.getByLabel("Comparison").getByText("did not converge").first()).toBeVisible();
  await page.getByRole("button", { name: "Hide commit details" }).click();
  await expect(page.getByLabel("Commit details", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Show commit details" }).click();
});

test("strata cells can be opened", async ({ page }) => {
  await open(page, "time");
  const c = page.getByTestId("strata");
  await expect(c).toHaveAttribute("data-files", /\d+/);
  await page.waitForTimeout(700);
  const b = (await c.boundingBox())!;
  await c.click({ position: { x: 140, y: b.height - 25 } });
  await page.getByRole("button", { name: "Open file" }).click();
  await expect(page.getByTestId("code").getByText("MIT License")).toBeVisible();
});

test("graph: details, highlighting, filters, zoom, tangled histories", async ({ page }) => {
  await open(page, "graph");
  const g = page.getByTestId("graph");
  await g.getByRole("button", { name: /Merge branch 'light-time'/ }).hover();
  await expect(page.getByTestId("preview")).toContainText("Merge of 2 parents");
  await g.getByRole("button", { name: /Merge branch 'light-time'/ }).click();
  const d = page.getByLabel("Commit details");
  await expect(d).toContainText(sha("v0.2.0"));
  await d.getByRole("button", { name: "Ancestors" }).click();
  await expect(d).toContainText(`${git(REPO, "rev-list", "--count", "v0.2.0")} commits highlighted`);
  await d.getByRole("button", { name: "Descendants" }).click();
  await expect(d).toContainText(`${git(REPO, "rev-list", "--all", "--ancestry-path", "^v0.2.0").split("\n").length + 1} commits highlighted`);
  await d.getByRole("button", { name: "Trace branch" }).click();
  await expect(d).toContainText(`${git(REPO, "rev-list", "--first-parent", "--count", "v0.2.0")} commits highlighted`);
  await d.getByRole("button", { name: "Close details" }).click();
  await page.getByLabel("Highlight author").fill("mei");
  await expect(page.getByText(`(${git(REPO, "rev-list", "--all", "--author=Mei", "--count")} match)`)).toBeVisible();
  await page.getByRole("button", { name: /Clear/ }).click();
  await page.getByLabel("Highlight commit type").selectOption("merge");
  await expect(page.getByText(`(${git(REPO, "rev-list", "--all", "--merges", "--count")} match)`)).toBeVisible();
  await page.getByRole("button", { name: /Clear/ }).click();
  await page.getByRole("button", { name: "Zoom out" }).click(); await page.getByRole("button", { name: "Zoom in" }).click(); await page.getByRole("button", { name: "Zoom in" }).click();
  await page.getByLabel("Center on a branch or tag").selectOption({ label: "Tag v0.1.0" });
  await expect(d).toContainText(sha("v0.1.0"));
  await expect(g.locator(`[data-oid="${sha("v0.1.0")}"]`)).toBeInViewport();
  const all = await ids(page), t = join(W, "repos/fixture-tangle");
  await open(page, "graph", all["fixture-tangle"]);
  await expect(page.getByTestId("graph").locator("svg path")).toHaveCount(git(t, "rev-list", "--all", "--parents").split("\n").reduce((a, l) => a + l.split(" ").length - 1, 0));
  await page.getByRole("button", { name: /^Octopus/ }).hover();
  await expect(page.getByTestId("preview")).toContainText("Merge of 3 parents");
});

test("commit explorer filters and opens a historical diff", async ({ page }) => {
  await open(page, "commits");
  const total = (n: string) => expect(page.getByText(new RegExp(`of ${n} commits?$`))).toBeVisible();
  await page.getByLabel("Message").fill("viewer"); await total(git(REPO, "rev-list", "--all", "-i", "--grep=viewer", "--count"));
  await page.getByRole("button", { name: "Clear filters" }).click();
  await page.getByLabel("Author").fill("ravi@"); await total(git(REPO, "rev-list", "--all", "--author=ravi@", "--count"));
  await page.getByRole("button", { name: "Clear filters" }).click();
  await page.getByLabel("Hash").fill(sha("v0.3.0").slice(0, 10)); await expect(page.getByTestId("commit-list").getByRole("button")).toHaveCount(1);
  await page.getByLabel("Hash").fill("zz"); await expect(page.getByText("only the characters 0–9 and a–f")).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await page.getByLabel("Changed file").fill("moons.csv"); await total("1");
  await page.getByRole("button", { name: "Clear filters" }).click();
  await page.getByLabel("Branch").selectOption("rust-core"); await total(git(REPO, "rev-list", "--count", "rust-core"));
  await page.getByLabel("Commit type").selectOption("fix"); await expect(page.getByTestId("commit-list").getByRole("button")).toHaveCount(1);
  await page.getByRole("button", { name: "Clear filters" }).click();
  await page.getByTestId("commit-list").getByText("refactor: move the maths into orrery/core").click();
  const d = page.getByLabel("Commit details");
  await expect(d).toContainText("orrery/kepler.py → orrery/core/kepler.py");
  await d.getByRole("button", { name: /plot_orbit/ }).click();
  await expect(page.getByLabel("Comparison")).toContainText("from orrery.core.kepler import");
  await page.keyboard.press("Escape"); await expect(page.getByLabel("Comparison")).toHaveCount(0);
});

test("comparison studio", async ({ page }) => {
  await open(page, "compare");
  await expect(page.getByText(/changed files?/).first()).toBeVisible();
  const choose = async (side: "From" | "To", name: string) => { await page.getByRole("button", { name: new RegExp(`^${side}:`) }).click(); await page.getByLabel("Find a version").fill(name); await page.locator(".panel").getByRole("button", { name: new RegExp(`^${name} `) }).first().click(); };
  await choose("From", "v0.1.0"); await choose("To", "v0.3.0");
  const files = git(REPO, "diff", "--name-status", "-M", "v0.1.0", "v0.3.0").split("\n").length;
  await expect(page.getByText(`${files} changed files`)).toBeVisible();
  await page.getByLabel("Changed files").getByRole("button", { name: /planets\.csv/ }).click();
  const c = page.getByLabel("Comparison", { exact: true });
  await expect(c).toContainText("0.00677");
  await page.getByRole("button", { name: "Next change" }).click(); await page.getByRole("button", { name: "Previous change" }).click();
  await page.getByRole("button", { name: "Copy selected lines" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("venus,0.723,0.00677");
  await page.getByRole("button", { name: "Show as one column" }).click(); await expect(page.getByRole("button", { name: "Show side by side" })).toBeVisible();
  await page.getByRole("button", { name: "Show side by side" }).click();
  await page.getByRole("button", { name: "Next file" }).click(); await page.getByRole("button", { name: "Previous file" }).click();
  await page.getByLabel("Changed files").getByRole("button", { name: /icon\.png/ }).click();
  await expect(page.getByAltText("Before")).toBeVisible(); await expect(page.getByAltText("After")).toBeVisible();
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Before" }).click()]);
  expect(git(REPO, "hash-object", "--no-filters", (await dl.path())!)).toBe(git(REPO, "rev-parse", "v0.1.0:viewer/assets/icon.png"));
  await page.getByRole("button", { name: "Swap sides" }).click(); await expect(page).toHaveURL(/from=v0.3.0&to=v0.1.0/);
  await page.getByRole("button", { name: "Uncommitted changes" }).click();
  await expect(c).toContainText("An edit that was never committed.");
  await expect(page.getByText("1 changed file", { exact: true })).toBeVisible();
  await choose("From", "main"); await choose("To", "rust-core");
  await expect(page.getByLabel("Changed files")).toContainText("core/src/lib.rs");
});

test("unchanged lines unfold", async ({ page }) => {
  await open(page, `commits?sel=${sha("main~1")}&file=CHANGELOG.md`);
  await expect(page.getByLabel("Comparison")).toContainText("Speed controls in the viewer");
  await open(page, `compare?from=v0.1.0&to=main&old=orrery/kepler.py&new=orrery/core/kepler.py`);
  await expect(page.getByText("Both versions are identical")).toBeVisible();
  await open(page, `compare?from=${sha("v0.1.0~5")}&to=v0.3.0&file=viewer/viewer.js`);
  await page.getByRole("button", { name: "Show all unchanged lines" }).click();
  await expect(page.getByLabel("Comparison", { exact: true })).toContainText("sky.stroke()");
});

test("file explorer: old trees, history with renames, line origins", async ({ page }) => {
  await open(page, "files?at=v0.1.0");
  const tree = page.getByRole("tree");
  await tree.getByRole("button", { name: /^orrery/ }).click();
  await tree.getByRole("button", { name: /legacy_julian/ }).click();
  await expect(page.getByTestId("code")).toContainText("def julian_day(year, month, day)");
  await open(page, "files?at=HEAD&path=orrery/core/kepler.py&tab=history");
  const v = page.getByTestId("versions");
  await expect(v).toContainText("from orrery/kepler.py");
  await expect(v).toContainText(`${git(REPO, "log", "--follow", "--format=%h", "--", "orrery/core/kepler.py").split("\n").length} changes`);
  await v.getByRole("button", { name: "Compare" }).nth(0).click(); await v.getByRole("button", { name: "Compare" }).nth(2).click();
  await expect(page.getByLabel("Comparison", { exact: true })).toContainText("for _ in range(50)");
  await open(page, "files?at=HEAD&path=orrery/core/kepler.py&tab=origins");
  await page.getByRole("button", { name: /^Line 9: fix: stop iterating/ }).or(page.getByRole("button", { name: /fix: stop iterating/ })).first().click();
  await expect(page.getByTestId("origin")).toContainText("fix: stop iterating once the answer settles");
  await page.getByRole("button", { name: "Trace before this change" }).click();
  await expect(page.getByTestId("code")).toContainText("for _ in range(10)");
  await open(page, "files?at=HEAD&path=orrery/core/kepler.py&tab=origins");
  await page.getByRole("button", { name: /fix: stop iterating/ }).first().click(); await page.getByRole("button", { name: "Open commit" }).click();
  await expect(page.getByLabel("Commit details")).toContainText("fix: stop iterating once the answer settles");
  await open(page, "files?path=viewer/assets/icon.png"); await expect(page.getByAltText(/icon\.png at this commit/)).toBeVisible();
  await open(page, `files?path=${encodeURIComponent("docs/観測メモ.md")}`); await expect(page.getByTestId("code")).toContainText("木星");
  await open(page, "files?path=scripts/plot_orbit.py");
  await expect(page.getByRole("alert")).toContainText("does not exist");
  await page.getByRole("button", { name: "Look in deleted files" }).click(); await expect(page.getByRole("heading", { name: "scripts/plot_orbit.py" })).toBeVisible();
});

test("finds a deleted file, recovers it and proves the bytes", async ({ page }) => {
  await open(page, "recovery");
  await page.getByLabel("Find a deleted file").fill("julian");
  await expect(page.getByTestId("deleted-list").getByRole("button")).toHaveCount(1);
  await page.getByTestId("deleted-list").getByRole("button").click();
  await expect(page.getByTestId("code")).toContainText("Accepts YYYY-MM-DD");
  await page.getByRole("tab", { name: "All versions" }).click(); await expect(page.getByTestId("versions")).toContainText("3 changes");
  await page.getByRole("tab", { name: "Deleted alongside" }).click(); await expect(page.getByText("time.py")).toBeVisible();
  await page.getByRole("button", { name: "What can be found?" }).click(); await expect(page.getByRole("dialog")).toContainText("garbage-collected"); await page.getByRole("button", { name: "Close", exact: true }).click();
  const del = git(REPO, "log", "--diff-filter=D", "-1", "--format=%H", "--", "orrery/legacy_julian.py"), blob = git(REPO, "rev-parse", `${del}^:orrery/legacy_julian.py`);
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Download" }).click()]);
  expect(git(REPO, "hash-object", "--no-filters", (await dl.path())!)).toBe(blob);
  await page.getByRole("button", { name: "Recover last version" }).click();
  await page.getByTestId("picks").getByRole("button", { name: "Preview" }).click(); await expect(page.getByRole("dialog")).toContainText("def from_iso"); await page.getByRole("button", { name: "Close", exact: true }).click();
  const before = readdirSync(REC).length;
  await page.getByRole("button", { name: "Preview recovery" }).click();
  await expect(page.getByTestId("plan")).toContainText("Create");
  expect(readdirSync(REC).length).toBe(before);
  await page.getByRole("button", { name: "Recover 1 file" }).click();
  await expect(page.getByTestId("result")).toContainText("1 file recovered and verified");
  await expect(page.getByTestId("result")).toContainText(blob);
  const target = (await page.getByTestId("result").getByText(/^recovered\//).textContent())!.replace("recovered/", "");
  expect(git(REPO, "hash-object", "--no-filters", join(REC, target))).toBe(blob);
  await page.getByRole("button", { name: "Open recovery log" }).click();
  await expect(page.getByTestId("log")).toContainText("orrery/legacy_julian.py");
  expect(git(REPO, "status", "--porcelain")).toBe("M README.md");
});

test("named folder: conflicts keep the existing file", async ({ page }) => {
  const dir = `named-${Date.now()}`;
  for (const round of [1, 2]) {
    await open(page, "recovery?tab=recover");
    await page.getByRole("button", { name: /^Commit:/ }).click(); await page.getByLabel("Find a version").fill(round === 1 ? "v0.1.0" : "v0.3.0"); await page.keyboard.press("Enter");
    await page.getByLabel("File path").fill("orrery/__init__.py"); await page.getByRole("button", { name: "Add file" }).click();
    await expect(page.getByTestId("picks")).toContainText("__init__.py");
    await page.getByText("Folder you name").click();
    await page.getByLabel("Folder name").fill("../outside"); await page.getByRole("button", { name: "Preview recovery" }).click(); await expect(page.getByRole("alert")).toContainText("Unsafe path refused");
    await page.getByLabel("Folder name").fill(dir); await page.getByRole("button", { name: "Preview recovery" }).click();
    await expect(page.getByTestId("plan")).toContainText(round === 1 ? "Create" : "Create under a new name");
    await page.getByRole("button", { name: "Recover 1 file" }).click(); await expect(page.getByTestId("result")).toContainText("recovered and verified");
  }
  expect(readFileSync(join(REC, dir, "orrery/__init__.py"), "utf8")).toContain("0.1.0");
  expect(readdirSync(join(REC, dir, "orrery")).sort()).toEqual(["__init__.py", `__init__.recovered-${sha("v0.3.0").slice(0, 8)}.py`]);
});

test(RW ? "writable mount: replacing a file needs the name and leaves a backup" : "read-only mount: restoring into the repository is refused", async ({ page }) => {
  await open(page, "recovery?tab=recover");
  if (!RW) {
    await expect(page.getByRole("radio", { name: /Back into the repository/ })).toBeDisabled();
    const r = await page.request.post(`/api/repos/${id}/recovery/plan`, { data: { items: [{ commit: "main", path: "LICENSE" }], kind: "worktree" }, headers: { "X-GTM-Request": "1" } });
    expect(r.status()).toBe(403);
    return;
  }
  const mine = readFileSync(join(REPO, "README.md"), "utf8"), index = readFileSync(join(REPO, ".git/index")), head = sha("HEAD");
  await page.getByLabel("File path").fill("README.md"); await page.getByRole("button", { name: "Add file" }).click();
  await page.getByRole("radio", { name: /Back into the repository/ }).check();
  await page.getByLabel("If a file already exists").selectOption("overwrite");
  await page.getByRole("button", { name: "Preview recovery" }).click();
  await expect(page.getByTestId("plan")).toContainText("uncommitted changes");
  const go = page.getByRole("button", { name: "Recover 1 file" });
  await expect(go).toBeDisabled();
  await page.getByLabel(/Type fixture-orrery to confirm/).fill("fixture-orrery"); await go.click();
  await expect(page.getByTestId("result")).toContainText("recovered and verified");
  const b = (await page.getByTestId("result").getByText(/^recovered\/backups/).textContent())!.replace("recovered/", "");
  expect(readFileSync(join(REC, b), "utf8")).toBe(mine);
  expect(git(REPO, "hash-object", "README.md")).toBe(git(REPO, "rev-parse", "HEAD:README.md"));
  expect(readFileSync(join(REPO, ".git/index")).equals(index)).toBe(true);
  expect(sha("HEAD")).toBe(head);
  writeFileSync(join(REPO, "README.md"), mine);
});

test("search and command palette", async ({ page }) => {
  await open(page, "overview"); await expect(page.getByTestId("kpis")).toBeVisible();
  await page.keyboard.press("Control+k");
  const p = page.getByRole("dialog"), s = p.getByRole("combobox");
  await s.fill("julian"); await expect(p.getByRole("option", { name: /legacy_julian/ })).toBeVisible();
  await s.fill("mei"); await expect(p.getByRole("option", { name: /Mei Tanaka/ })).toBeVisible();
  await s.fill("v0.2"); await expect(p.getByRole("option", { name: /^v0.2.0/ })).toBeVisible();
  await s.fill(sha("v0.3.0").slice(0, 7)); await expect(p.getByRole("option", { name: /release 0.3.0/ })).toBeVisible();
  await s.fill("kepler"); await expect(p.getByRole("option", { name: "orrery/kepler.py renamed, or on another branch" })).toBeVisible();
  await s.fill("deleted"); await page.keyboard.press("Enter"); await expect(page).toHaveURL(/tab=deleted/);
  for (const [cmd, url] of [["open chronoscope", /time/], ["open constellation", /constellation/], ["two repositories", /pair/], ["open commits", /commits/], ["compare commits", /compare/], ["recovery center", /tab=recover/], ["open settings", /settings/], ["all repositories", /\/repositories$/]] as const) { await open(page, "overview"); await expect(page.getByTestId("kpis")).toBeVisible(); await page.keyboard.press("/"); await s.fill(cmd); await page.keyboard.press("Enter"); await expect(page).toHaveURL(url); }
  await page.keyboard.press("Control+k"); await page.keyboard.press("ArrowDown"); await page.keyboard.press("ArrowUp"); await page.keyboard.press("Escape"); await expect(p).toHaveCount(0);
});

test("themes and settings persist", async ({ page }) => {
  await page.goto("/settings");
  await page.getByLabel("Theme", { exact: true }).selectOption("light"); await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.reload(); await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.getByRole("button", { name: /^Theme:/ }).click(); await page.getByRole("button", { name: /^Theme:/ }).click(); await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByLabel("Comparisons").selectOption("unified"); await page.getByLabel("Motion").selectOption("off"); await page.getByLabel("Times").selectOption("author");
  await open(page, `commits?sel=${sha("v0.1.0")}`); await expect(page.getByLabel("Commit details")).toContainText("UTC+01:00");
  await open(page, "time"); await page.getByRole("button", { name: "First commit" }).click(); await expect(page.getByTestId("headline")).toHaveText("Start the project");
});

test("exports hold the real history", async ({ page }) => {
  await open(page, "reports");
  const n = git(REPO, "rev-list", "--all", "--count");
  await expect(page.getByRole("link", { name: "Patch" })).toBeVisible();
  const names = await page.locator("main a[download]").evaluateAll((a) => a.map((x) => (x as HTMLAnchorElement).href));
  expect(names.length).toBeGreaterThanOrEqual(13);
  for (const u of names) { const r = await page.request.get(u); expect(r.status(), u).toBe(200); expect((await r.body()).length, u).toBeGreaterThan(20); }
  const [d] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "JSON" }).first().click()]);
  const j = JSON.parse(readFileSync((await d.path())!, "utf8"));
  expect(j.commits.map((c: { oid: string }) => c.oid).sort()).toEqual(git(REPO, "rev-list", "--all").split("\n").sort());
  await page.getByLabel("Author").fill("ines"); await expect(page.getByText(`${git(REPO, "rev-list", "--all", "--author=ines", "--count")} commits`)).toBeVisible();
  expect(n).toBe(String(j.count));
});

// ---------- the newer modules, each checked against git ----------
const API = (p: string) => `/api/repos/${id}${p}`;
const tree = (rev: string) => git(REPO, "ls-tree", "-r", "--name-only", rev).split("\n");

test("chronoscope: clicking the instrument travels, links to other branches open, unknown commits explain", async ({ page }) => {
  await open(page, "time"); const s = page.getByTestId("scope"), all = +git(REPO, "rev-list", "--count", "main");
  await expect(s).toHaveAttribute("data-index", String(all - 1));
  const b = (await s.boundingBox())!; await s.click({ position: { x: 60, y: b.height / 2 } });
  await expect.poll(async () => +(await s.getAttribute("data-index"))!).toBeLessThan(6);
  const oid = new URL(page.url()).searchParams.get("at")!; await expect(page.getByTestId("strata")).toHaveAttribute("data-commit", oid);
  await expect(page.getByTestId("headline")).toHaveText(git(REPO, "log", "-1", "--format=%s", oid));
  await open(page, `time?at=${sha("rust-core")}`); await expect(page.getByTestId("headline")).toHaveText("test: circular orbit in Rust");
  await open(page, `time?at=${"ab".repeat(20)}`); await expect(page.getByText("This commit is unavailable")).toBeVisible(); await page.getByText("Return to HEAD").click(); await expect(s).toBeVisible();
});

test("the timeline strip carries a moment through the views", async ({ page }) => {
  await open(page, "files"); const rail = page.getByTestId("rail"); await expect(rail).toBeVisible();
  await rail.getByRole("button", { name: /Earlier|Previous/ }).click();
  const at = new URL(page.url()).searchParams.get("at")!; expect(git(REPO, "rev-list", "main")).toContain(at);
  await page.getByRole("button", { name: /README.md/ }).first().click(); await expect(page).toHaveURL(new RegExp(`at=${at}`));
});

test("theater: the file count of every stop equals git's tree", async ({ page }) => {
  await open(page, "theater"); const t = page.getByTestId("theater"); await expect(t).toHaveAttribute("data-pos", "0");
  for (let i = 0; i < 6; i++) {
    const oid = (await t.getAttribute("data-oid"))!; expect(+(await t.getAttribute("data-files"))!).toBe(tree(oid).length);
    const was = await t.getAttribute("data-pos"); if (await page.getByRole("button", { name: "Next milestone" }).isDisabled()) break;
    await page.getByRole("button", { name: "Next milestone" }).click(); await expect(t).not.toHaveAttribute("data-pos", was!);
  }
  await page.getByLabel("Position in the replay").fill("0"); await page.getByLabel("Speed").selectOption("16"); await page.getByRole("button", { name: "Play" }).click();
  const last = +git(REPO, "rev-list", "--first-parent", "--count", "main") - 1;
  await expect(t).toHaveAttribute("data-pos", String(last), { timeout: 15_000 }); expect(+(await t.getAttribute("data-files"))!).toBe(tree("main").length);
  await expect(page).toHaveURL(new RegExp(sha("main"))); await page.reload(); await expect(t).toHaveAttribute("data-pos", String(last));
  await page.getByRole("button", { name: "Inspect" }).click(); await expect(page).toHaveURL(/time/);
});

test("constellation: every commit is a star; ancestry, filters and camera", async ({ page }) => {
  await open(page, `constellation?sel=${sha("v0.2.0")}`); const c = page.getByTestId("constellation");
  await expect(c).toHaveAttribute("data-commits", git(REPO, "rev-list", "--all", "--count"));
  await expect(c).toHaveAttribute("data-lit", git(REPO, "rev-list", "--count", "v0.2.0"));
  await page.getByRole("button", { name: "Main line" }).click(); await expect(page).toHaveURL(/mode=branch/);
  await page.getByLabel("Light up a commit type").selectOption("merge"); await expect(page.getByRole("button", { name: `Clear (${git(REPO, "rev-list", "--all", "--merges", "--count")})` })).toBeVisible();
  await page.getByRole("button", { name: "Zoom in" }).click(); await expect(page).toHaveURL(/cam=/);
  await page.getByRole("button", { name: "Tilted" }).click(); await expect(page).toHaveURL(/view=tilted/);
  await page.getByRole("button", { name: "Show everything" }).click(); await expect(page).not.toHaveURL(/cam=/);
  await page.getByRole("button", { name: "Close details" }).click(); await expect(page.getByLabel("Commit details")).toHaveCount(0);
});

test("branches: distances and joins equal git's, and divergence is not called a conflict", async ({ page }) => {
  await open(page, "branches"); await expect(page.getByTestId("branch-map")).toBeVisible();
  for (const b of git(REPO, "for-each-ref", "--format=%(refname:short)", "refs/heads").split("\n")) {
    const [behind, ahead] = git(REPO, "rev-list", "--left-right", "--count", `HEAD...${b}`).split("\t");
    await expect(page.locator("tr", { has: page.getByRole("button", { name: b, exact: true }) }).locator("td").nth(1)).toHaveText(`${behind}${ahead}`);
  }
  await page.locator("table").getByRole("button", { name: "rust-core", exact: true }).click();
  await expect(page.getByLabel("Selected branch")).toContainText("That alone does not mean that merging would conflict");
  await expect(page.getByLabel("Selected branch")).toContainText(git(REPO, "merge-base", "HEAD", "rust-core").slice(0, 8));
  await page.getByRole("button", { name: "What it changed" }).click(); await expect(page.getByTestId("since-summary")).toBeVisible();
});

test("archaeology: a renamed file's whole life, folders, deleted files", async ({ page }) => {
  await open(page, "lens?path=orrery/core/kepler.py"); const n = git(REPO, "log", "--follow", "--format=%H", "main", "--", "orrery/core/kepler.py").split("\n").length;
  await expect(page.getByTestId("lens-story")).toContainText(`changed ${n - 1} more`); await expect(page.getByTestId("lens-story")).toContainText("It was called orrery/kepler.py before");
  await expect(page.getByLabel("Comparison")).toBeVisible();
  const url = page.url(); await page.keyboard.press("ArrowLeft"); await expect(page).not.toHaveURL(url); await expect(page.getByTestId("beat")).toBeVisible();
  await page.getByLabel("File or folder").fill("docs"); await page.getByRole("button", { name: /^docs folder/ }).click(); await expect(page.getByTestId("lens-story")).toContainText("docs appeared");
  await page.getByLabel("File or folder").fill("legacy"); await page.getByRole("button", { name: /legacy_julian.py deleted/ }).click(); await expect(page.getByTestId("lens-story")).toContainText("It was deleted on");
  await page.getByLabel("File or folder").fill("no/such/file"); await page.keyboard.press("Enter"); await expect(page.getByText("appears in this history")).toBeVisible();
});

test("impact: every stated importer really names the changed file", async ({ page, request }) => {
  const at = git(REPO, "log", "-1", "--format=%H", "main", "--", "orrery/core/kepler.py"), d = await (await request.get(API(`/impact?commit=${at}`))).json();
  expect(d.users.length).toBeGreaterThan(0);
  for (const u of d.users) if (!u.before) expect(git(REPO, "show", `${at}:${u.from}`).split("\n")[u.line - 1], JSON.stringify(u)).toMatch(/import|from/);
  await open(page, `impact?at=${at}`); await expect(page.getByTestId("reach")).toBeVisible();
  await expect(page.getByText("confirmed in the code")).toBeVisible(); await expect(page.getByText("Worth a look, not a dependency")).toBeVisible();
  await page.getByRole("button", { name: new RegExp(d.users[0].from.split("/").pop().replace(".", "\\.")) }).first().click(); await expect(page).toHaveURL(/files.*path=/); await expect(page.getByTestId("code")).toBeVisible();
});

test("constellation: calendar and commit order, growth, pointing, filters, on to 3D", async ({ page }) => {
  await open(page, "constellation"); const c = page.getByTestId("constellation"), n = Number(git(REPO, "rev-list", "--all", "--count")); await expect(c).toHaveAttribute("data-layout", "time"); await expect(c).toHaveAttribute("data-unit", "month"); await expect(page.getByText("One turn is one month")).toBeVisible();
  await page.getByRole("button", { name: "Commit order" }).click(); await expect(c).toHaveAttribute("data-layout", "order"); await page.waitForTimeout(1200); await page.reload(); await expect(c).toHaveAttribute("data-layout", "order");
  await page.getByLabel("Moment of growth").fill("9"); await expect(c).toHaveAttribute("data-shown", "10"); await expect(page.getByTestId("growth")).toContainText(`10 of ${n}`); await page.getByLabel("Growth speed").selectOption("4"); await page.getByRole("button", { name: "Watch it grow" }).click(); await expect(page.getByRole("button", { name: "Pause the growth" })).toBeVisible(); await expect.poll(async () => +(await c.getAttribute("data-shown"))!).toBeGreaterThan(14); await expect(c).toHaveAttribute("data-shown", String(n), { timeout: 12000 }); await expect(page.getByRole("button", { name: "Watch it grow" })).toBeVisible();
  await page.getByRole("button", { name: "Filter" }).click(); await page.getByLabel("Light up an author").fill("Mei"); await expect(c).toHaveAttribute("data-hit", git(REPO, "rev-list", "--all", "--author=Mei", "--count")); await page.keyboard.press("Escape"); await page.getByRole("button", { name: /^Clear \(/ }).click(); await expect(c).toHaveAttribute("data-hit", "");
  // The first commit lies in the centre: point at it, choose it, see it in 3D.
  const first = git(REPO, "rev-list", "--max-parents=0", "main"), s = await c.evaluate((x, o) => (x as unknown as { locate(o: string): { x: number; y: number } }).locate(o), first), m = (await c.boundingBox())!; expect(Math.hypot(s.x - m.x - m.width / 2, s.y - m.y - (m.height - 58) / 2)).toBeLessThan(m.height * 0.2); await page.mouse.move(s.x, s.y); await expect(page.getByTestId("star-tip")).toContainText(first.slice(0, 8)); await expect(page.getByTestId("star-tip")).toContainText(git(REPO, "log", "-1", "--format=%s", first)); await page.mouse.click(s.x, s.y); await expect(page).toHaveURL(new RegExp(`sel=${first}`)); await page.getByRole("button", { name: "Open in 3D" }).click(); await expect(page.getByTestId("observatory")).toHaveAttribute("data-selected", first.slice(0, 10));
});

test("architecture as a disc: every file once, folders open, inspector agrees with git", async ({ page, request }) => {
  await open(page, "architecture?show=files"); const a = page.getByTestId("architecture"), files = tree("HEAD"), at = async (p: string) => a.evaluate((c, p) => (c as unknown as { locate(p: string): { x: number; y: number } }).locate(p), p); await expect(a).toHaveAttribute("data-nodes", String(files.length)); await expect(page.getByTestId("arch-facts")).toContainText(String(files.length)); await page.waitForTimeout(1800);
  const f = "orrery/core/kepler.py", s = await at(f); await page.mouse.move(s.x, s.y); await expect(page.getByTestId("file-tip")).toContainText(f); await page.mouse.click(s.x, s.y); const p = page.getByTestId("arch-chosen"); await expect(p).toHaveAttribute("data-path", f); const log = git(REPO, "log", "--follow", "--format=%s", "--", f).split("\n"); await expect(page.getByTestId("arch-history")).toContainText(log[0]); await expect(page.getByTestId("arch-history")).toContainText(`${log.length} versions`);
  const d = await (await request.get(API("/architecture?commit=HEAD"))).json(), into = d.edges.filter((e: [string, string]) => e[1] === f); for (const e of into) await expect(p).toContainText(e[0]); await p.getByRole("button", { name: "Open file" }).click(); await expect(page).toHaveURL(/files\?at=.*kepler/); await page.goBack(); await expect(p).toBeVisible();
  await page.getByRole("button", { name: "Clear selection" }).click(); await page.getByRole("button", { name: /^orrery 7 files$/ }).click(); await expect(p).toHaveAttribute("data-path", "orrery/"); await expect(p).toContainText(`${files.filter((x) => x.startsWith("orrery/")).length} files`); await p.getByRole("button", { name: "Look inside" }).click(); await expect(a).toHaveAttribute("data-folder", "orrery"); await expect(a).toHaveAttribute("data-nodes", String(files.filter((x) => x.startsWith("orrery/")).length)); await page.getByRole("navigation", { name: "Folder path" }).getByRole("button", { name: "All folders" }).click(); await expect(a).toHaveAttribute("data-nodes", String(files.length));
  await page.getByLabel("Colour").selectOption("type"); await expect(page).toHaveURL(/hue=type/); await page.getByRole("button", { name: /^py \d+$/ }).click(); await expect(page.getByRole("button", { name: /^py \d+$/ })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Links", exact: true }).click(); await expect(a).toHaveAttribute("data-show", "links"); await expect(a).toHaveAttribute("data-links", String(new Set(d.edges.map((e: [string, string]) => e[0] + e[1])).size)); await page.waitForTimeout(1800); const box = (await a.boundingBox())!, before = await at(f); await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.wheel(0, -400); await expect.poll(async () => Math.hypot((await at(f)).x - before.x, (await at(f)).y - before.y)).toBeGreaterThan(30); await page.getByRole("button", { name: "Show everything" }).click(); await expect.poll(async () => Math.hypot((await at(f)).x - before.x, (await at(f)).y - before.y)).toBeLessThan(2);
  const n = await at(f); await page.mouse.click(n.x, n.y); await expect(p).toHaveAttribute("data-path", f); await page.keyboard.press("Escape"); await expect(p).toHaveCount(0);
});

test("number keys move between areas, and through the views of one", async ({ page }) => {
  await open(page, "overview"); await expect(page.getByTestId("kpis")).toBeVisible(); await page.keyboard.press("2"); await expect(page).toHaveURL(/\/graph/); await page.keyboard.press("2"); await expect(page).toHaveURL(/\/observatory/); await page.keyboard.press("4"); await expect(page).toHaveURL(/\/analytics/); await page.keyboard.press("2"); await expect(page).toHaveURL(/\/observatory/); await page.keyboard.press("6"); await expect(page).toHaveURL(/\/capsules/);
});

test("since then: versions and days, numbers from git, exports", async ({ page }) => {
  await open(page, "since"); await page.getByRole("button", { name: "v0.1.0" }).click();
  const n = git(REPO, "rev-list", "--count", "v0.1.0..HEAD"), files = git(REPO, "diff", "-M", "--name-only", "v0.1.0", "HEAD").split("\n").length;
  await expect(page.getByTestId("since-summary")).toContainText(`${n} commits`); await expect(page.getByTestId("since-summary")).toContainText(`${files} files`);
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "CSV", exact: true }).click()]); expect(readFileSync((await dl.path())!, "utf8").trim().split("\r\n").length).toBe(files + 1);
  await page.getByRole("button", { name: "See every line" }).click(); await expect(page).toHaveURL(/compare/); await page.goBack();
  await page.getByRole("button", { name: "Days" }).click(); await page.getByLabel("From", { exact: true }).fill("2024-04-03"); await page.getByLabel("to", { exact: true }).fill("2024-05-20");
  const old = git(REPO, "rev-list", "-1", "--before=2024-04-03T23:59:59", "main"), now = git(REPO, "rev-list", "-1", "--before=2024-05-20T23:59:59", "main");
  await expect(page.getByTestId("since-summary")).toContainText(`${git(REPO, "rev-list", "--count", `${old}..${now}`)} commits`);
  await page.getByLabel("From", { exact: true }).fill("1999-01-01"); await expect(page.getByRole("alert")).toBeVisible();
});

test("evolution: filters and totals equal git's numstat", async ({ page }) => {
  await open(page, "analytics"); const n = git(REPO, "rev-list", "--all", "--count"), sum = page.getByTestId("evolution-summary");
  await expect(sum).toContainText(`${n} commits`);
  const stat = git(REPO, "log", "--all", "--no-merges", "-M", "--numstat", "--format=", "--", "docs").split("\n").filter(Boolean).map((l) => l.split("\t"));
  await page.getByLabel("Folder", { exact: true }).fill("docs"); await expect(sum).toContainText(`${stat.reduce((a, l) => a + (+l[0] || 0), 0)} lines added`);
  await page.getByRole("button", { name: "Clear" }).click(); await expect(sum).toContainText(`${n} commits`);
  await page.getByLabel("Person").selectOption({ label: "Mei Tanaka" }); await expect(sum).toContainText(`${git(REPO, "rev-list", "--all", "--count", "--author=Mei")} commits by 1 person`);
  await page.getByRole("button", { name: "Clear" }).click(); await page.getByRole("button", { name: "Lines changed" }).click();
  await page.getByTestId("treemap").getByRole("button", { name: "Open folder orrery", exact: true }).click({ position: { x: 10, y: 6 } }); await expect(page.getByRole("button", { name: "Up" })).toBeVisible(); await page.getByRole("button", { name: "Up" }).click();
  await page.getByTestId("volume").scrollIntoViewIfNeeded(); const v = (await page.getByTestId("volume").boundingBox())!; await page.mouse.move(v.x + v.width * 0.3, v.y + 40); await page.mouse.down(); await page.mouse.move(v.x + v.width * 0.6, v.y + 40, { steps: 4 }); await page.mouse.up(); await expect(page).toHaveURL(/since=.*until=/);
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "CSV", exact: true }).click()]); expect(readFileSync((await dl.path())!, "utf8")).toContain("path,changes");
});

test("architecture: stated imports, comparison, co-change kept apart", async ({ page, request }) => {
  const d = await (await request.get(API("/architecture?commit=HEAD"))).json(); expect(d.total).toBe(tree("HEAD").length);
  for (const [from, , line] of d.edges) expect(git(REPO, "show", `HEAD:${from}`).split("\n")[line - 1]).toMatch(/import|from|src|href|mod |use |include/);
  await open(page, "architecture?base=v0.1.0"); const a = page.getByTestId("architecture"); await expect(a).not.toHaveAttribute("data-nodes", "0");
  await expect(page.getByTestId("arch-diff")).toContainText(`${git(REPO, "diff", "-M", "--name-only", "v0.1.0", "HEAD").split("\n").length} files changed`);
  await page.getByTestId("arch-diff").getByRole("button").first().click(); await expect(page).toHaveURL(/node=/); await page.getByRole("button", { name: "Clear selection" }).click();
  await page.getByRole("button", { name: "Changed together" }).click(); await expect(page.getByText("a pattern, not a dependency")).toBeVisible();
  await page.getByRole("button", { name: "Imports", exact: true }).click(); await page.getByLabel("Folder", { exact: true }).selectOption("orrery"); await expect(a).toHaveAttribute("data-nodes", /^\d+$/);
  await page.getByRole("button", { name: "Stop comparing" }).click(); await expect(page.getByText("Most connected")).toBeVisible();
});

test("health signals state their rule and lead to the evidence", async ({ page }) => {
  await open(page, "health"); await expect(page.getByText("Nothing in this history stands out")).toBeVisible();
  await open(page, "health", (await ids(page))["fixture-busy"]); await expect(page.getByText("They are no judgement")).toBeVisible(); await expect(page.getByText("Index matches the repository")).toBeVisible();
  const s = page.getByTestId("signals").locator("section"); expect(await s.count()).toBeGreaterThan(0);
  await s.first().locator("li button").first().click(); await expect(page).not.toHaveURL(/health/); await expect(page.getByRole("alert")).toHaveCount(0);
});

test("time capsules: create, find on the chronoscope, compare, edit, export, delete", async ({ page }) => {
  for (const c of await (await page.request.get(API("/capsules"))).json()) await page.request.delete(API(`/capsules/${c.id}`), { headers: { "X-GTM-Request": "1" } }); // left by an earlier run on the same volume
  await open(page, `capsules?at=${sha("v0.1.0")}`); await page.getByLabel("Name", { exact: true }).fill("First orbit"); await page.getByLabel("Tags").fill("demo"); await page.getByLabel("Notes").fill("It worked."); await page.getByRole("button", { name: "Create capsule" }).click();
  await expect(page.getByRole("heading", { name: "First orbit" })).toBeVisible();
  await open(page, "capsules?at=v0.3.0"); await page.getByLabel("Name", { exact: true }).fill("Speed"); await page.getByRole("button", { name: "Create capsule" }).click(); await expect(page.getByRole("heading", { name: "Speed" })).toBeVisible();
  await page.reload(); const list = page.getByLabel("Capsules", { exact: true }).locator("ol > li"); await expect(list).toHaveCount(2); await expect(list.first()).toContainText("First orbit");
  for (const b of await page.getByLabel("Compare", { exact: true }).all()) await b.check(); await page.getByRole("button", { name: "Compare the two ticked" }).click(); await expect(page).toHaveURL(new RegExp(`${sha("v0.1.0")}.*${sha("v0.3.0")}`)); await page.goBack();
  await page.getByRole("button", { name: "Edit Speed" }).click(); await page.getByLabel("Name", { exact: true }).fill("Speed controls"); await page.getByRole("button", { name: "Save capsule" }).click(); await expect(page.getByRole("heading", { name: "Speed controls" })).toBeVisible();
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Markdown" }).click()]); expect(readFileSync((await dl.path())!, "utf8")).toContain("It worked.");
  page.on("dialog", (d) => d.accept()); await page.getByRole("button", { name: "Delete Speed controls" }).click(); await expect(list).toHaveCount(1);
  expect(git(REPO, "tag").split("\n")).toEqual(["v0.1.0", "v0.2.0", "v0.3.0"]);
});

test("storyboard: suggested scenes, own scenes, save, export", async ({ page }) => {
  await open(page, "storyboard"); const s = page.getByTestId("scenes").locator("li"); await expect(s.first()).toBeVisible(); const n = await s.count(); expect(n).toBeGreaterThan(4);
  await page.getByLabel("Caption of scene 1").fill("Day one"); await page.getByRole("button", { name: "Remove scene 2" }).click(); await expect(s).toHaveCount(n - 1);
  await page.getByLabel("Commit to add").selectOption({ index: 3 }); await page.getByRole("button", { name: "Add scene" }).click();
  await page.getByLabel("Title of the story").fill("Orbits"); await page.getByRole("button", { name: "Save storyboard" }).click(); await expect(page).toHaveURL(/board=/);
  await page.reload(); await expect(page.getByLabel("Caption of scene 1")).toHaveValue("Day one"); await expect(page.getByLabel("Title of the story")).toHaveValue("Orbits");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "HTML" }).click()]); const h = readFileSync((await dl.path())!, "utf8"); expect(h).toContain("Day one"); expect(h).toContain("data:image/png");
  await page.getByRole("button", { name: "Make a film" }).click(); await expect(page.getByRole("heading", { name: "Your storyboard as a film" })).toBeVisible(); await expect(page.getByLabel("Title")).toHaveValue("Orbits");
});

for (const [shape, w, h] of [["16:9", 768, 432], ["9:16", 432, 768], ["1:1", 432, 432]] as const) test(`journey video ${shape}: cancel, render, download, right size`, async ({ page }) => {
  test.setTimeout(180_000); await open(page, "journey"); await page.getByRole("button", { name: shape, exact: true }).click(); await page.getByLabel("Size").selectOption("0.4");
  await page.getByLabel(/^Main part/).fill("6"); await expect(page.getByText(`${w} × ${h}`)).toBeVisible();
  const go = page.getByRole("button", { name: "Render film" }); await expect(go).toBeEnabled();
  if (shape === "16:9") { await go.click(); await expect(page.getByTestId("render")).toBeVisible(); await page.getByRole("button", { name: "Cancel" }).click(); await expect(page.getByText("Rendering cancelled")).toBeVisible(); await expect(page.getByTestId("render")).toHaveCount(0); }
  await go.click(); await expect(page.getByTestId("film")).toBeVisible({ timeout: 150_000 });
  const v = await page.getByTestId("film").locator("video").evaluate(async (e: HTMLVideoElement) => { if (e.readyState < 1) await new Promise((r) => (e.onloadedmetadata = r)); return [e.videoWidth, e.videoHeight, e.duration]; });
  expect(v.slice(0, 2)).toEqual([w, h]); expect(v[2]).toBeGreaterThan(8); expect(v[2]).toBeLessThan(11);
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /^Download/ }).click()]); const f = (await dl.path())!; expect(readFileSync(f).length).toBeGreaterThan(20_000);
  writeFileSync(join(W, `journey-${w}x${h}${dl.suggestedFilename().slice(-5).replace("-", "")}`), readFileSync(f));
});

test("notebook: a saved place returns to the same view, an investigation keeps notes", async ({ page }) => {
  await open(page, `graph?sel=${sha("v0.2.0")}&mode=ancestors`); await expect(page.getByLabel("Commit details")).toBeVisible(); await page.getByRole("button", { name: "Zoom in" }).click(); await expect(page).toHaveURL(/view=/); const url = page.url();
  await page.getByTestId("notebook-button").click(); const nb = page.getByLabel("Notebook", { exact: true }).last(); await nb.getByLabel("Name for this place").fill("Light time"); await nb.getByRole("button", { name: "Save", exact: true }).click(); await expect(nb.getByRole("button", { name: /^Light time/ })).toBeVisible();
  await nb.getByRole("button", { name: "Start one here" }).click(); await nb.getByLabel("Notes").fill("Who changed the solver?"); await nb.getByRole("button", { name: "Save notes" }).click(); await expect(page.getByText("Notes saved")).toBeVisible();
  await open(page, "overview"); await page.getByTestId("notebook-button").click(); await nb.getByRole("button", { name: /^Light time/ }).click(); await expect(page).toHaveURL(url);
  await nb.getByRole("button", { name: /^Investigation 1/ }).click(); await expect(nb.getByLabel("Notes")).toHaveValue("Who changed the solver?");
  await nb.getByRole("button", { name: "Remove Light time" }).click(); await expect(nb.getByRole("button", { name: /^Light time/ })).toHaveCount(0);
});

test("the guided tour walks through the sample and ends", async ({ page }) => {
  await page.goto("/repositories"); await page.getByRole("button", { name: "Take the tour" }).click(); await expect(page).toHaveURL(/time/); const t = page.getByTestId("tour"); await expect(t).toBeVisible();
  for (let i = 0; i < 12 && await t.count(); i++) { await t.getByRole("button").filter({ hasText: /Next|Done|Finish/ }).click(); await page.waitForTimeout(350); }
  await expect(t).toHaveCount(0);
});

test("two repositories side by side", async ({ page }) => {
  const all = await ids(page); await page.goto(`/pair?a=${id}&b=${all["fixture-tangle"]}`); await expect(page.getByTestId("pair-summary")).toContainText("They share no commits");
  await page.goto(`/pair?a=${all["fixture-tangle"]}&b=${all["fixture-bare.git"]}`); await expect(page.getByTestId("pair-summary")).toContainText("they have a common Git history");
});

test("joining identities changes the count, not the history", async ({ page }) => {
  await page.goto(`/settings?repo=${id}`); const before = git(REPO, "log", "--all", "--format=%H%ae"); const p = page.locator("#people");
  await p.getByRole("checkbox", { name: /Mei Tanaka/ }).check(); await p.getByRole("checkbox", { name: /Ravi Menon/ }).check(); await p.getByLabel("Name for the joined person").fill("Mei and Ravi"); await p.getByRole("button", { name: "Join 2 identities" }).click(); await expect(page.getByText("Mei and Ravi is now one person")).toBeVisible();
  await open(page, "overview"); await expect(page.getByTestId("kpis")).toContainText("3contributors");
  await page.goto(`/settings?repo=${id}`); await p.getByRole("button", { name: "Separate" }).click(); await expect(page.getByText("separated again")).toBeVisible(); expect(git(REPO, "log", "--all", "--format=%H%ae")).toBe(before);
});

test("storage: clear the cache, rebuild the index, nothing is lost", async ({ page }) => {
  await page.goto(`/settings?repo=${id}`); await page.getByRole("button", { name: "Clear cache" }).click(); await expect(page.getByText("Cache cleared")).toBeVisible();
  page.on("dialog", (d) => d.accept()); await page.getByRole("button", { name: /^Rebuild the index/ }).click(); await expect(page.getByText("History refreshed")).toBeVisible({ timeout: 20_000 });
  await open(page, "capsules"); await expect(page.getByRole("heading", { name: "First orbit" })).toBeVisible();
});

test("shallow, detached and damaged repositories say what is wrong and still open", async ({ page }) => {
  const all = await ids(page), VIEWS = ["overview", "time", "theater", "constellation", "graph", "branches", "commits", "files", "lens?path=README.md", "impact", "since?from=HEAD~1", "analytics", "architecture", "health", "storyboard"];
  for (const n of ["fixture-shallow", "fixture-detached", "fixture-broken"]) for (const v of VIEWS) { await open(page, v, all[n]); await page.waitForTimeout(350); await expect(page.getByText("This view stopped working"), `${n} ${v}`).toHaveCount(0); if (n !== "fixture-broken") await expect(page.getByRole("alert"), `${n} ${v}`).toHaveCount(0); }
  await open(page, "overview", all["fixture-shallow"]); await expect(page.getByText("This is a shallow clone").first()).toBeVisible();
  await open(page, "health", all["fixture-shallow"]); await expect(page.getByText("Complete history (no)")).toBeVisible();
  await open(page, "time", all["fixture-detached"]); await expect(page.getByLabel("Branch", { exact: true })).toHaveValue("HEAD");
  await open(page, "files?path=docs/maths.md", all["fixture-broken"]); await expect(page.getByRole("alert")).toBeVisible();
});

test("loading states appear while the server is slow", async ({ page }) => {
  await page.route("**/api/repos/*/**", async (r) => { await new Promise((k) => setTimeout(k, 1200)); await r.continue().catch(() => undefined); });
  for (const v of ["overview", "theater", "analytics", "health"]) { await open(page, v); await expect(page.locator(".skel").first()).toBeVisible(); }
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("smaller controls: drag, wheel, full screen, copy, uploads, notebook list, HTML report", async ({ page }) => {
  test.setTimeout(90_000);
  await open(page, "time"); const s = page.getByTestId("scope"), at = async () => +(await s.getAttribute("data-index"))!; await expect(s).toHaveAttribute("data-index", /\d/);
  const b = (await s.boundingBox())!, start = await at(); await page.mouse.move(b.x + 700, b.y + 100); await page.mouse.down(); await page.mouse.move(b.x + 1050, b.y + 100, { steps: 8 }); await page.mouse.up(); await expect.poll(at).toBeLessThan(start);
  const mid = await at(); await page.mouse.wheel(0, 120); await expect.poll(at).toBeGreaterThan(mid);
  await page.getByRole("button", { name: /^Copy/ }).first().click(); expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^[0-9a-f]{40}$/);
  await open(page, "theater"); await page.getByRole("button", { name: "Full screen", exact: true }).click(); await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true); await page.getByRole("button", { name: "Leave full screen" }).click(); await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false);
  await open(page, "constellation"); const c = (await page.getByTestId("constellation").boundingBox())!; await page.mouse.move(c.x + 300, c.y + 500); await page.mouse.down(); await page.mouse.move(c.x + 420, c.y + 540, { steps: 5 }); await page.mouse.up(); await expect(page).toHaveURL(/cam=/);
  const [dl] = await (async () => { await open(page, "reports"); return Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "HTML report" }).click()]); })(); const h = readFileSync((await dl.path())!, "utf8"); expect(h).toContain(git(REPO, "rev-list", "--all", "--count")); expect(h).not.toContain("<script");
  // Keep a recovery list with an investigation, empty the list, bring it back.
  await open(page, `time?at=${sha("v0.1.0")}`); await page.goto(`/r/${id}/files?at=${sha("v0.1.0")}&path=orrery/legacy_julian.py`); await page.getByRole("button", { name: "Recover this version" }).click(); await expect(page).toHaveURL(/tab=recover/);
  await page.getByTestId("notebook-button").click(); const nb = page.getByLabel("Notebook", { exact: true }).last(); await nb.getByRole("button", { name: "Start one here" }).click(); await nb.getByRole("button", { name: "Save recovery list" }).click(); await expect(nb.getByRole("button", { name: /^Restore 1 files? to the list/ })).toBeVisible(); await nb.getByRole("button", { name: /^Restore 1/ }).click();
  // A real bundle, then a ZIP without history.
  const f = join(W, "ui.bundle"); execFileSync("git", ["-c", "safe.directory=*", "-C", REPO, "bundle", "create", "-q", f, "--all"]); await page.goto("/repositories"); await page.getByLabel("Bundle or ZIP file").setInputFiles(f); await expect(page).toHaveURL(/\/r\/.*overview/, { timeout: 30_000 }); await expect(page.getByTestId("kpis")).toBeVisible();
  await page.goto("/repositories"); const zip = Buffer.from("504b0506" + "00".repeat(18), "hex"); await page.getByLabel("Bundle or ZIP file").setInputFiles({ name: "code.zip", mimeType: "application/zip", buffer: zip }); await expect(page.getByRole("alert").or(page.getByText(/no history|history/i)).first()).toBeVisible();
});

test("bad input gets an explanation, never a blank page", async ({ page }) => {
  await page.goto("/r/nope/overview"); await expect(page.getByText("not in the list any more")).toBeVisible();
  await open(page, "nonsense"); await expect(page.getByText("There is no such view")).toBeVisible();
  await open(page, "compare?from=nope&to=main"); await expect(page.getByRole("alert")).toContainText("matches “nope”");
  await open(page, "commits?sel=deadbeef"); await expect(page.getByLabel("Commit details").getByRole("alert")).toBeVisible();
  await page.goto("/repositories");
  await page.getByLabel("Repository address").fill("https://127.0.0.1/x/y"); await page.getByRole("button", { name: "Clone", exact: true }).click(); await expect(page.getByRole("alert")).toContainText("private or local network");
  await page.getByLabel("Bundle or ZIP file").setInputFiles({ name: "a.bundle", mimeType: "x/y", buffer: Buffer.from("not a bundle") }); await expect(page.getByRole("alert")).toContainText("not a Git bundle");
  const all = await ids(page);
  await open(page, "time", all["fixture-empty"]); await expect(page.getByText("has no commits yet")).toBeVisible();
  await open(page, "compare", all["fixture-bare.git"]); await expect(page.getByRole("button", { name: "Uncommitted changes" })).toHaveCount(0);
});

test("a server failure is shown with a way out", async ({ page }) => {
  deliberate = true;
  await page.route("**/api/**/overview", (r) => r.abort());
  await open(page, "overview");
  await expect(page.getByRole("alert")).toContainText("not answering");
  await page.unroute("**/api/**/overview"); await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByTestId("kpis")).toBeVisible();
  deliberate = false;
});

test("refresh notices new commits; removal keeps the files", async ({ page }) => {
  const t = join(W, "repos/fixture-tangle"), all = await ids(page);
  execFileSync("git", ["-c", "safe.directory=*", "-c", "user.name=F", "-c", "user.email=f@example.org", "-C", t, "commit", "-q", "--allow-empty", "-m", `Later ${Date.now()}`]);
  await open(page, "overview", all["fixture-tangle"]);
  await page.getByText("has changed since it was indexed").getByRole("button", { name: "Refresh history" }).click();
  await expect(page.getByTestId("kpis").getByRole("button", { name: new RegExp(`^${git(t, "rev-list", "--all", "--count")} commits`) })).toBeVisible();
  await page.goto("/repositories");
  await page.getByTestId("repos").locator("li", { hasText: "fixture-tangle" }).getByRole("button", { name: "Remove" }).click();
  await page.getByRole("button", { name: "Remove from list" }).click();
  await expect(page.getByTestId("repos").getByText("fixture-tangle", { exact: true })).toHaveCount(0);
  expect(existsSync(join(t, ".git/HEAD"))).toBe(true);
});

test("works on a phone-sized screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const v of ["overview", "time", "graph", "commits", "compare", "files", "recovery", "reports", "theater", "observatory", "constellation", "branches", "lens?path=README.md", "impact", "since?from=v0.1.0", "analytics", "architecture", "health", "capsules", "storyboard", "journey"]) {
    await open(page, v); await page.waitForTimeout(600);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), v).toBeLessThanOrEqual(390);
    await page.screenshot({ path: `test-results/phone-${v.split("?")[0]}.png` });
  }
});

for (const scheme of ["dark", "light"] as const) test(`accessibility rules hold in the ${scheme} theme`, async ({ page }) => {
  test.setTimeout(240_000);
  await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
  const found: string[] = [];
  for (const v of ["overview", "time", "graph", `commits?sel=${sha("v0.3.0")}&file=CHANGELOG.md`, "compare?from=v0.1.0&to=main", "files?path=orrery/core/kepler.py&tab=origins", "recovery?tab=deleted&path=orrery/legacy_julian.py", "recovery?tab=recover", "reports", "theater", "observatory", "observatory?sel=v0.2.0", "observatory?sel=v0.1.0,v0.3.0&lv=1", "constellation", "constellation?lay=order&view=tilted", "branches?b=rust-core", "lens?path=orrery/tables.py", "impact?at=v0.3.0", "since?from=v0.1.0", "analytics", "architecture?base=v0.1.0", "architecture?show=files&hue=type&node=orrery/", "health", "capsules", "storyboard", "journey", "/", "/settings", "/pair"]) {
    await (v.startsWith("/") ? page.goto(v) : open(page, v)); await page.waitForTimeout(900);
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    for (const x of r.violations) found.push(`${v}: ${x.id} (${x.impact}) ${x.nodes.slice(0, 2).map((n) => n.html.slice(0, 160) + " " + (n.any[0]?.message ?? "").slice(0, 140)).join(" || ")}`);
  }
  expect(found).toEqual([]);
});

test("no console errors, page errors or server errors anywhere", () => {
  // Remotion tries to report each render to its maker. The content security policy stops that request, which the browser logs.
  // The software graphics driver used in tests remarks that taking a screenshot of a WebGL canvas is slow.
  // The browser logs every deliberate 4xx answer from the tests above.
  const problems = existsSync(LOG) ? readFileSync(LOG, "utf8").split("\n").filter(Boolean) : [];
  expect(problems.filter((p) => !/status of 4\d\d/.test(p) && !/remotion\.pro/.test(p) && !/GPU stall due to ReadPixels/.test(p))).toEqual([]);
});
