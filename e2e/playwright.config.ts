import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: ".", workers: 1, fullyParallel: false, retries: 0, timeout: 60_000, reporter: [["list"], ["json", { outputFile: "test-results/results.json" }]],
  use: { baseURL: process.env.GTM_URL ?? "http://localhost:8083", launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] }, viewport: { width: 1440, height: 900 }, screenshot: "only-on-failure", permissions: ["clipboard-read", "clipboard-write"], timezoneId: "Asia/Kolkata" },
});
