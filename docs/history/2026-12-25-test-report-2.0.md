# Test report, version 2.0.0

25 December 2026. Linux host with 2 CPU cores, Docker, Node 22, Chromium. Earlier reports are in [history](history).

## Results

| Suite | Result |
|---|---|
| Server, against repositories built with `git` | 36 of 36 pass |
| Interface units | 19 of 19 pass |
| Browser tests on the container, repository folder read-only | 51 of 51 pass |
| Browser tests on the container, repository folder writable | 51 of 51 pass |
| Private clone, wrong token, hostile redirect | 8 of 8 pass |
| Every view at 1920×1080, 1600×900, 1440×900, 1366×768, 1024×768, 768×1024 and 390×844 | 161 of 161 without sideways overflow, alerts or console errors |
| axe rules WCAG 2 A and AA, 24 pages, dark and light | no violations |
| `npm audit` | 0 known vulnerabilities |

Container: becomes healthy; 10 repositories, 7 recovery entries and 7 notes survived a restart; the server runs as user 1000 without capabilities on a read-only file system; it stops cleanly; no error in its log. An index made by version 1 opens without being rebuilt.

The build itself was tested with base images that trust this test machine's proxy certificate. The Dockerfile is the one you have.

## Failures on the way

They were real defects unless noted, and are fixed.

- One lost object stopped the import of a whole repository.
- A shallow clone deepened later did not get its older commits.
- "A large change" stayed on screen in Theater while later, small commits played.
- Names in the treemap had too little contrast on mid-tones. The scale now has six steps.
- The sample repository could no longer be opened once another one existed.
- Words from comments in Rust files were taken for package names.
- Capsules from the first run were still there in the second. That was correct, the test was wrong.

## Speed

ripgrep: 2,422 commits, 231 files, 557 people. Imported in 1.4 s.

| Request | First time | Again |
|---|---|---|
| Overview | 34 ms | 2 ms |
| Growth data for Theater | 144 ms | 13 ms |
| Branches | 57 ms | 57 ms |
| Evolution | 12 ms | 9 ms |
| Impact of HEAD | 42 ms | 2 ms |
| Architecture compared with 0.10.0 | 162 ms | 146 ms |
| Since 0.10.0 | 167 ms | 158 ms |

Larger repositories were not measured in this round.

## Not tested

Docker Desktop on Windows with this version, the tunnel behind its password, other browsers, real touch devices, screen readers, power failure and full disk. Single controls without a test are marked in [INTERACTION_INVENTORY.md](INTERACTION_INVENTORY.md).

## Pictures

[Before and after](images/before-after.jpg). Every view in both themes: `docs/screens`.
