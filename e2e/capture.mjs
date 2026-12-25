// Takes pictures of every view in both themes. Usage: GTM_URL=http://localhost:8083 node capture.mjs [folder] [repository name]
import { chromium } from "@playwright/test";
import fs from "node:fs";
const b = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] }), base = process.env.GTM_URL ?? "http://localhost:8083", dir = process.argv[2] ?? "../docs/screens"; fs.mkdirSync(dir, { recursive: true });
const repos = await (await fetch(base + "/api/repos")).json(), id = repos.find((r) => (process.argv[3] ? r.name === process.argv[3] : r.source === "sample")).id;
const VIEWS = ["", "overview", "time", "theater", "graph", "observatory", "constellation", "branches", "commits", "files", "lens?path=README.md", "impact?at=v0.3.0", "compare?from=v0.1.0&to=HEAD", "since?from=v0.1.0", "analytics", "architecture", "health", "recovery", "capsules", "storyboard", "journey", "reports", "settings", "pair"];
for (const colorScheme of ["dark", "light"]) {
  const p = await (await b.newContext({ baseURL: base, viewport: { width: 1440, height: 900 }, colorScheme, reducedMotion: "reduce" })).newPage();
  for (const v of VIEWS) { await p.goto(v === "" ? "/repositories" : v === "settings" || v === "pair" ? `/${v}` : `/r/${id}/${v}`); await p.waitForLoadState("networkidle"); if (v === "theater") await p.keyboard.press("End"); await p.waitForTimeout(900); await p.screenshot({ path: `${dir}/${colorScheme}-${v.split("?")[0] || "home"}.jpg`, type: "jpeg", quality: 78 }); }
}
await b.close();
