# Regression report

## 2.3.1 to 2.4.0

- New: the online version on Vercel accepts repositories. Each visitor can clone public ones and upload bundles and ZIPs. See `docs/VERCEL.md`. It is switched on with `GTM_ONLINE=true` and off everywhere else.
- New, also on your own computer: a ZIP that holds a `.git` folder or a `.bundle` file is imported. Before, it was only explained.
- Everything else, including addresses, stored data and `docker compose`, is unchanged.

Evidence: 89 of 89 browser tests against the release server with a writable mount, 42 server tests, 40 unit tests. The Vercel image ran as two containers behind a router that switched between them: cloning from GitHub, a bundle, a 106 MB ZIP and a ZIP with a bundle inside, 19 views of each repository, both containers wiped halfway, and a second visitor who saw nothing of the first. The container tests of `docker compose` were not run again for this version.

## 2.3.0 to 2.3.1

Two faults found by a full check of all controls, both fixed. Nothing else changed.

- 3D Observatory: after **Clear**, typing at once in another filter box could bring the cleared filter back, so nothing matched.
- Landing page: in a hidden or slowed-down window the page took the pause for a slow computer and lowered its picture quality for good.

Evidence: 89 of 89 browser tests in the container on the read-only mount and 89 of 89 on the writable one, 40 server tests, 40 unit tests, 196 of 196 combinations of view and window size, 64 landing page checks. 977 presses of single controls in 25 pages gave no script error and no failed request.

## 2.2.0 to 2.3.0

The site now opens on a landing page. The list of repositories moved from `/` to `/repositories`. All other addresses are unchanged, and so are the API and the stored data.

- The landing page is `frontend/welcome.html` with `frontend/src/welcome/` and `frontend/public/welcome/`. It uses the app's own 3D graph code. It loads nothing from other servers.
- The logo leads from a repository to the list, and from the list to the landing page.
- If `welcome.html` is missing from the web folder, `/` shows the list of repositories as before.
- Fixed: pressing Play in Theater could freeze the replay at the first commit, now and then. A browser may date its first frame just before the press, which moved the replay to before the beginning. The growth rings on the list of repositories had the same weakness.
- Browser tests: `e2e/landing.spec.ts`. The whole browser suite ran in the container with the read-only mount: 87 of 88 passed. The other one read the theme too early; it was corrected and passed on its own. The writable mount was not run again for this version.

## 2.1.0 to 2.2.0

| Question | Answer | How it is known |
|---|---|---|
| Do the earlier features still work? | Yes, as far as they were tested | All 77 browser tests of 2.1.0 are still there and pass, with 8 new ones, on a read-only and a writable mount |
| Were tests changed? | Yes, where behaviour changed on purpose: a chosen commit moves to the centre, links are curves, orbit is the first layout. No check was removed. One limit was widened: a double click now has to come 1.6 times closer instead of 2 | `e2e/observatory.spec.ts` |
| Did the server change? | Only its version number | `git diff` of `backend/src` is empty |
| Protections, Docker, port, data | unchanged | 39 server tests, 8 checks of private cloning, restart keeps 13 repositories, 7 recovery entries and 11 notes |
| Sideways overflow, alerts, console errors | none | 28 pages at 7 sizes, 196 of 196 |

**Changed on purpose.** The 3D graph opens in orbit. Views saved in 2.1.0 keep the timeline. The constellation opens as a calendar unless the days are too busy; commit order is one press away. Its author and day filters are behind the Filter button. Architecture opens as files when a version has no imports.

## 2.0.0 to 2.1.0

| Question | Answer | How it is known |
|---|---|---|
| Do the earlier features still work? | Yes, as far as they were tested | All 51 browser tests of 2.0 pass, on a read-only and a writable mount |
| Were tests changed? | Four commands in the palette test have new names, two fixtures and the new view were added to lists, and one remark of the software graphics driver about screenshots is ignored | `e2e/app.spec.ts` |
| Were tests removed or weakened? | None removed. The remark above is the only new exception. | |
| Is data kept? | Yes. 13 repositories, 7 recovery entries and 11 notes survived a restart. The database format did not change. | `e2e/run.sh` |
| Do old addresses work? | Yes | the old tests use them |
| Does anything write to repositories? | Nothing new. The new requests only read. | dragging test compares refs, HEAD and status; `scene.rs` |
| Protections: read-only mount, safe recovery, paths, links, clone addresses, tokens | unchanged and tested | 38 server tests, 8 checks of private cloning and redirects |
| Docker, port 8083, localhost only | unchanged | `docker-compose.yml` differs in the image name only |
| Sideways overflow, alerts, console errors | none | 25 pages at 7 sizes, 175 of 175 |

### Behaviour that changed on purpose

- Tabs open a view as it was left instead of empty. Press the tab again to start over.
- "Open repository" in the palette lists the repositories instead of leaving for the start page. "Show all repositories" does that.
- "Search commits" is now "Find commit" and searches inside the palette.
- The description at the right end of the second row gave way to breadcrumbs. It appears when pointing at a tab.
