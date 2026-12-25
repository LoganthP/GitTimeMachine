import { chromium } from "@playwright/test";
import fs from "node:fs";
import crypto from "node:crypto";
const browser = await chromium.launch({ channel: "chrome" });
const pass = process.env.GTM_AUDIT_PASSWORD;
if (!pass) throw Error("Set GTM_AUDIT_PASSWORD for the configured Cloudflare hostname before running this audit.");
const stage = process.argv[2]==="before"?"before":"after";
await Promise.all(
  [
    "http://localhost:8083",
    "https://queries-follows-also-harmony.trycloudflare.com",
    "https://mxxxq-49-37-169-217.run.pinggy-free.link",
  ].map(async (origin, i) => {
    const context = await browser.newContext({
      baseURL: origin,
      ...(i === 1
        ? { httpCredentials: { origin, username: "gittime", password: pass } }
        : {}),
    });
    const page = await context.newPage(),
      results = [],
      calls = [];
    page.setDefaultTimeout(12000);
    page.on("response", (r) => {
      if (r.url().includes("/api/"))
        calls.push([new URL(r.url()).pathname, r.status()]);
    });
    page.on("pageerror", (e) => calls.push(String(e)));
    try {
      const r = await page.goto("/repositories");
      results.push([
        r.status(),
        crypto
          .createHash("sha256")
          .update(await r.body())
          .digest("hex"),
        await page.title(),
      ]);
      const health = await context.request.get("/api/health");
      results.push([health.status(), await health.text()]);
      const repos = await (await context.request.get("/api/repos")).json();
      const id = repos.find((x) => x.source === "sample").id;
      for (const view of [
        "",
        "overview",
        "time",
        "graph",
        "commits",
        "compare",
        "files",
        "recovery",
        "reports",
        "settings",
        ...(stage === "before"
          ? []
          : ["capsules", "analytics", "architecture", "journey", "since"]),
      ]) {
        if (view)
          await page.goto(
            view === "settings" ? "/settings" : "/r/" + id + "/" + view,
          );
        await page.waitForLoadState("networkidle");
        results.push([
          view,
          await page
            .locator("main")
            .innerText()
            .then((x) => x.slice(0, 90)),
          await page
            .locator(
              "button,input,select,a,textarea,[role=button],canvas,summary",
            )
            .evaluateAll((ns) =>
              ns.map(
                (n) =>
                  n.ariaLabel ||
                  n.title ||
                  n.placeholder ||
                  n.innerText?.slice(0, 60) ||
                  n.tagName,
              ),
            ),
        ]);
        if (!i && view)
          await page.screenshot({
            path: "../docs/" + stage + "-" + (view || "home") + ".png",
          });
      }
    } catch (e) {
      results.push(String(e));
      try {
        results.push((await context.request.get("/api/health")).status());
      } catch (e) {
        results.push(String(e));
      }
    }
    fs.writeFileSync(
      "../docs/" + stage + i + ".json",
      JSON.stringify({ origin, results, calls }, null, 2),
    );
    console.log(
      origin,
      results.length,
      JSON.stringify(results[0]).slice(0, 150),
    );
  }),
);
await browser.close();
