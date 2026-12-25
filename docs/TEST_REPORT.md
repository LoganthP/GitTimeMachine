# Test report, version 2.2.0

25 December 2026. Linux host with 2 CPU cores and no graphics card, Docker, Node 22, Chromium. Earlier reports are in [history](history).

| Suite | Result |
|---|---|
| Server, against repositories built with `git` | 39 of 39 pass |
| Interface units, including random histories in the 3D model, the calendar and the disc of files | 40 of 40 pass |
| Browser tests on the container, repository folder read-only | 85 of 85 pass |
| Browser tests on the container, repository folder writable | 85 of 85 pass |
| Private clone, wrong token, hostile redirect | 8 of 8 pass |
| Every view at 1920×1080, 1600×900, 1440×900, 1366×768, 1024×768, 768×1024 and 390×844 | 196 of 196 without sideways overflow, alerts or console errors |
| axe rules WCAG 2 A and AA, 29 pages, dark and light | no violations |
| `npm audit` | 0 known vulnerabilities |

Container: healthy, data survives a restart, runs as user 1000 without capabilities on a read-only file system, stops cleanly, no error in its log.

The image was built with base images that trust this test machine's proxy certificate. The Dockerfile is the one you have.

## Failures on the way

Defects in the application, found by tests or by looking, and fixed:

- The shader for the links did not compile at first, so no link was drawn.
- Commits drawn as meshes were far too slow without a graphics card. They are lit discs now.
- The constellation could stop with "Invalid time value" when its growth was started, because the first picture may carry an earlier time than the click.
- During fast replay the inspector stayed on the first commit. This was wrong in 2.1.0 too.
- The opening flight of the camera started from the wrong place and left the graph cut off.

Four older tests failed on the first full run in the container. They pressed on commits where these had been before the chosen one moved to the centre, or expected links to be straight. They were adapted, and both full runs were repeated from the start.

## More

- [Graph interaction tests and speed](GRAPH_INTERACTION_TEST_REPORT.md)
- [Regression report](REGRESSION_REPORT.md)

## Not tested

Version 2.2.0 on Docker Desktop for Windows, the tunnel behind its password, browsers other than Chromium, real touch devices, real graphics hardware, screen readers, power failure and full disk.

## Pictures

[3D graph](images/observatory.jpg), [constellation](images/constellation.jpg), [architecture](images/architecture.jpg). Every view in both themes: `docs/screens`.
