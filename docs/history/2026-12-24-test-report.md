# Release verification · 24 December 2026

## Environment and method

Windows, Docker Desktop, Compose v5.8.1, Node 24 and Chrome via Playwright. The pinned Playwright headless shell was absent, so chrome.config.ts used the installed Chrome channel. The initial shell launch did not exercise application code. Chrome opened each supplied origin independently. Only the sample was opened for repository navigation on live instances. Mutation tests used separate containers, SQLite volumes, synthetic histories and recovered folders on loopback ports 18083 and 18084.

## Final result

The final read-only Docker release passed 35/35 Playwright scenarios in 215 seconds, with zero skips, failures or flaky results. Together with 26 Rust and 15 Vitest tests this gives 76 passing tests. The separate HTTPS checks and repeated runs are excluded from that total. The fixture and live app used the same Docker image (2c0be22a5b3e). The core trace recorded 112 clicks and 621 API responses. Studio and navigation tests have separate assertions in the linked source.

Studio coverage included invalid commit rejection, metadata persistence across reload, two-checkpoint comparison, playback at the saved object, edit and delete, numeric comparison to Git numstat, binary and rename classification, Babel import navigation, date range endpoints and JSON totals, filtered CSV/HTML/JSON content, architecture timeline navigation, and cancellation followed by a downloaded and decoded 1280 by 720 WebM.

## Findings during repair

- Baseline Chrome ran 28 scenarios. 24 passed and four failed. Mounted import exceeded the five-second assertion, preventing the rest of the fixture setup. Consequent graph, empty/bare repository and refresh checks lacked their fixtures. The assertion now waits up to 30 seconds for actual completion.
- The first repaired read-only run passed 28/28. The isolated writable rerun passed 32/33 including worktree backup, unchanged Git index and HEAD, verified file bytes, and restoration of the fixture's pretest uncommitted edit. One rapid date jump timed out while other suites ran. Coalescing manual changes for 100 ms kept playback prefetch independent. The targeted writable retest passed 5/5 including playback, manual navigation, comparison and historical files.
- Axe found an unnamed mobile Search icon after its text disappeared below the breakpoint. Explicit naming corrected this. See studio-a11y.json for both themes across the five new views. The viewport sweep in viewports.json recorded 75 cases across 1920×1080, 1440×900, 1366×768, 820×1024 and 390×844. No document or main-area horizontal overflow or alert was recorded. This does not detect every clipped child or overlap.

## Backend, Git and security

- Rust release integration suite passed 26/26 in Docker. Tests include Git parent edges, comparisons, attribution, file identities, renames, deleted content, incremental reindexing, cancellation, empty/bare/detached/shallow states, LFS, symlinks, bundles and ZIP handling, path checks, recovery races, clone restrictions and exports. The suite checks that hooks do not run.
- The separate private HTTPS Git fixture passed eight checks in an isolated network namespace. Correct credentials fetched all 38 commits, wrong or missing credentials were refused, a redirect destination received zero requests and the test token was absent from saved files and logs.
- TypeScript checking, Vite production build and 15/15 Vitest checks passed. The additional parser tests cover type imports, re-exports, comments, dynamic expressions and syntax errors.
- A single 20,000-commit fast-import fixture took 11.40 s to index. Overview took 279 ms, deep graph page 9.8 ms, filtered commit page 14.8 ms, historical state 166 ms, deleted list 17.1 ms, timeline 64.7 ms and file history 2.7 ms. These are service measurements from one run, not end-to-end latency guarantees.

## Deployment

`docker compose up --build -d` rebuilt the image and kept the password gateway. The app runs as UID 1000 with read-only /repos, writable /data and /recovered, and worktree recovery disabled. The gateway alone publishes 127.0.0.1:8083. Production restart logged clean shutdown and both pre-existing repository IDs remained ready. The isolated container recreation retained the same six fixture IDs, two capsule records and seven recovery entries. Localhost and authenticated Cloudflare returned HTTP 200, matching HTML digests and healthy APIs across all 15 pages. Unauthenticated Cloudflare returned 401. Pinggy remained unreachable.

## Reproduction and evidence

Generate isolated fixtures with the existing e2e harness. Use GTM_FIXTURES=1 only against the test server. In e2e, run `npx playwright test -c chrome.config.ts` with GTM_URL pointing to the isolated instance. For worktree coverage only, enable the writable fixture mount and GTM_EXPECT_RW=1. Use viewports.mjs for the viewport and Studio axe sweep. The live audit script uses GTM_AUDIT_PASSWORD for its configured origin. The visual review contains 10 baseline and 30 final captures, all decoded by Chrome. Orrery-journey.webm was generated through the deployed app.

See [workflow evidence](WORKFLOW_EVIDENCE.md) and [limitations](KNOWN_LIMITATIONS.md).
