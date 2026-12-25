# Test report, version 2.1.0

25 December 2026. Linux host with 2 CPU cores and no graphics card, Docker, Node 22, Chromium. Earlier reports are in [history](history).

| Suite | Result |
|---|---|
| Server, against repositories built with `git` | 39 of 39 pass |
| Interface units, including random histories in the 3D model | 32 of 32 pass |
| Browser tests on the container, repository folder read-only | 77 of 77 pass |
| Browser tests on the container, repository folder writable | 77 of 77 pass |
| Private clone, wrong token, hostile redirect | 8 of 8 pass |
| Every view at 1920×1080, 1600×900, 1440×900, 1366×768, 1024×768, 768×1024 and 390×844 | 175 of 175 without sideways overflow, alerts or console errors |
| axe rules WCAG 2 A and AA, 27 pages, dark and light | no violations |
| `npm audit` | 0 known vulnerabilities |

Container: healthy, data survives a restart, runs as user 1000 without capabilities on a read-only file system, stops cleanly, no error in its log.

The image was built with base images that trust this test machine's proxy certificate. The Dockerfile is the one you have.

## Failures on the way

The first run of the 26 new tests failed 11 times. Five came from defects in the application, listed in [PRECISION_AUDIT_REPORT.md](PRECISION_AUDIT_REPORT.md). The others were mistakes in the tests: ambiguous names, no waiting for movements to end, and a wrong idea of what a merge changes. One size, 768×1024, failed because a button of the tutorial was cut off. All were repaired and repeated.

## More

- [Interaction tests and speed of the 3D graph](INTERACTION_TEST_REPORT.md)
- [Regression report](REGRESSION_REPORT.md)

## Not tested

Version 2.1.0 on Docker Desktop for Windows, the tunnel behind its password, browsers other than Chromium, real touch devices, real graphics hardware, screen readers, power failure and full disk.

## Pictures

[3D graph](images/observatory.jpg). Every view in both themes: `docs/screens`.
