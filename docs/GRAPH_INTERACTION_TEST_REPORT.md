# Graph interaction tests, version 2.2.0

25 December 2026. Real mouse, keyboard and touch events in Chromium, against the application in its container, on made-up repositories built with Git. Results are compared with what `git` says. The code is `e2e/observatory.spec.ts` and `e2e/app.spec.ts`. The report for 2.1.0 is in [history](history/2026-12-25-interaction-tests-2.1.md).

## What was asked for

| Check | How it was proven | Result |
|---|---|---|
| Graph rendering | nodes and links equal `git rev-list --all --parents` on three repositories and on 4,200 commits; the picture is not blank | PASS |
| Not a line any more | in orbit the graph takes at least 40% of the width and 45% of the height of the picture, small and large | PASS |
| Links connect | every curve is walked in 200 steps: it touches both commits and has no hole | PASS |
| It moves | growth on opening, commits gliding between layouts; the light on the links switches off | PASS |
| Zoom, pan, orbit, limits, reset, fit | position of the camera, all commits inside the picture | PASS |
| Selecting, clearing, several | click, Ctrl, Shift, empty space, Esc; shared ancestor equals `git merge-base` | PASS |
| Chosen commit in the centre | within 12 pixels, and not when switched off | PASS |
| Link highlighting | number of lit commits equals Git for ancestry, descendants and line | PASS |
| Replay | parents first, step, scrub, date, speed, pause; inspector keeps up at 8 commits a second; by month and by tag | PASS |
| Clustering | no link invented or lost at any level, on random histories; fold, unfold, isolate, toolbar switch | PASS |
| Constellation | calendar and commit order, growth, author filter equals Git, pointing, on to 3D | PASS |
| Constellation: message, path, branch and day filters | same request as elsewhere, not tested here | UNVERIFIED |
| Architecture, disc | one dot per file of `git ls-tree`, folders open, colours, types | PASS |
| Architecture, ring | links equal the import lines in the files at that commit; zoom; comparison of versions | PASS |
| Architecture inspector | last change and number of versions equal `git log --follow`; importers | PASS |
| Architecture: moving the picture by dragging, double click into a folder | | UNVERIFIED |
| From graph to commit, file, diff, 2D and back | address and content | PASS |
| Large history | see below | PASS |
| Without WebGL, driver lost | the 2D graph takes over, 3D can be tried again | PASS |
| Leaving and returning 30 times | graphics objects do not pile up | PASS |
| Keys, touch, saved views, exports, tutorial | as in 2.1.0 | PASS |

## Speed

Two processor cores, **no graphics card**, 1440×900. The pictures per second are those of software drawing, so they show the worst case. Real graphics hardware was not measured. "Script" is the work of the program itself for one picture.

| Repository | Shown | Opens in | Script | Pictures per second |
|---|---|---|---|---|
| claude-code, 1,547 commits | 232 groups, as it opens | 1.2 s | 0.8 ms | 20 |
| claude-code | every commit | 1.3 s | 2.4 ms | 14 |
| ripgrep, 2,422 commits | 79 groups, as it opens | 0.6 s | 0.8 ms | 24 |
| ripgrep | every commit | 1.3 s | 2.1 ms | 14 |
| Redis, 21,310 commits | 971 groups, as it opens | 1.8 s | 2.9 ms | 5 |
| Redis | every commit, 22,956 links | 2.4 s | 4.0 ms | 3 |

The first version of the new graph drew commits as meshes and managed 3 pictures a second on ripgrep. Drawing them as lit discs made one picture about fifteen times faster. Redis is slower than in 2.1.0 (12 and 9), because all of it is in view now and its links are thicker and curved. The light on the links stops by itself on machines this slow.
