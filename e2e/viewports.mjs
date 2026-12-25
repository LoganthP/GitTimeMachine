// Opens every view at every supported size and reports sideways overflow, controls outside the window, alerts and console errors.
// Usage: GTM_URL=http://localhost:8083 node viewports.mjs
import { chromium } from "@playwright/test";
import fs from "node:fs";
const b = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] }), base = process.env.GTM_URL ?? "http://localhost:8083", out = [];
const repos = await (await fetch(base + "/api/repos")).json(), id = (repos.find((r) => r.source === "sample") ?? repos.find((r) => r.name.includes("orrery"))).id;
const VIEWS = ["", "overview", "time", "theater", "graph", "observatory", "observatory?sel=v0.2.0", "observatory?lay=clusters", "constellation", "constellation?lay=order&view=tilted&sel=v0.2.0", "branches", "commits", "files", "lens?path=README.md", "impact?at=v0.3.0", "compare?from=v0.1.0&to=HEAD", "since?from=v0.1.0", "analytics", "architecture", "architecture?show=files&node=orrery/", "health", "recovery", "capsules", "storyboard", "journey", "reports", "settings", "pair"];
for (const [w, h] of [[1920, 1080], [1600, 900], [1440, 900], [1366, 768], [1024, 768], [768, 1024], [390, 844]]) {
  const p = await (await b.newContext({ baseURL: base, viewport: { width: w, height: h }, reducedMotion: "reduce", colorScheme: "dark" })).newPage(), errors = [];
  p.on("pageerror", (e) => errors.push(String(e))); p.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  for (const v of VIEWS) {
    errors.length = 0; await p.goto(v === "" ? "/repositories" : v === "settings" || v === "pair" ? `/${v}` : `/r/${id}/${v}`); await p.waitForLoadState("networkidle"); await p.waitForTimeout(250);
    const r = await p.evaluate(() => {
      const W = innerWidth, scrolls = (e) => { for (let x = e.parentElement; x; x = x.parentElement) { const o = getComputedStyle(x).overflowX; if ((o === "auto" || o === "scroll" || o === "hidden") && x.scrollWidth > x.clientWidth + 1) return true; } return false; };
      return { wide: document.documentElement.scrollWidth - W, main: document.querySelector("main").scrollWidth - document.querySelector("main").clientWidth, outside: [...document.querySelectorAll("main button, main input, main select, header button, header a")].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 1 && !e.classList.contains("sr-only") && (r.right > W + 1 || r.left < -1) && !scrolls(e); }).map((e) => (e.ariaLabel || e.innerText || e.tagName).slice(0, 40)).slice(0, 4), alerts: document.querySelectorAll("[role=alert]").length };
    });
    out.push({ size: `${w}x${h}`, view: v || "home", ok: r.wide <= 0 && r.main <= 0 && !r.outside.length && !r.alerts && !errors.length, ...r, errors: [...errors] });
  }
}
await b.close(); fs.writeFileSync("test-results/viewports.json", JSON.stringify(out, null, 1));
console.log(`${out.filter((x) => x.ok).length} of ${out.length} combinations pass`); for (const x of out.filter((x) => !x.ok)) console.log(JSON.stringify(x));
