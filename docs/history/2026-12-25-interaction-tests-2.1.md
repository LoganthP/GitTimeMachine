# Interaction tests, version 2.1.0

25 December 2026. Real mouse, keyboard and touch events in Chromium, against the application in its container, on made-up repositories built with Git. The code is `e2e/observatory.spec.ts`. Control by control: [INTERACTION_INVENTORY.md](INTERACTION_INVENTORY.md).

## Checks asked for in the 3D graph

| Check | How it was proven | Result |
|---|---|---|
| Rendering | WebGL context, more than 60 colours in the picture, nodes and connections equal `git rev-list --all --parents` | PASS |
| Turning | the camera moves, its target does not | PASS |
| Moving | the target moves | PASS |
| Zoom and its limits | wheel, 60 notches in and 130 out | PASS |
| Reset, fit | same camera as at the start; every commit inside the picture | PASS |
| Pointing | hash and author in the hint | PASS |
| Selecting, clearing | inspector shows the commit; empty space and Esc clear | PASS |
| Several nodes | Ctrl and Shift, shared ancestor equals `git merge-base` | PASS |
| Lit connections | number of lit commits equals Git for ancestry, descendants and line | PASS |
| Inspector | hashes, people, parents, children, files, counts against Git | PASS |
| Going from commit to commit | parent link, then browser Back | PASS |
| Filters by branch, author, kind, tag, message | counts equal `git rev-list` | PASS |
| Filter by days | hides exactly the commits that do not match; the number was not compared with Git | PARTIAL |
| Search | message filter and palette | PASS |
| Drawing after filtering | hidden nodes, counted cut links, picture not empty | PASS |
| Large repository | 4,200 commits, all links equal Git | PASS |
| Without WebGL | switched off, and lost while open | PASS |
| Keyboard | walk, focus, camera, replay, without a mouse | PASS |
| Touch | one finger, pinch, tap, emulated | PASS |
| Cleaning up | left and opened 30 times, graphics objects do not pile up | PASS |

Also tested: groups, focus on a part, replay with dates and speeds, commits of the same second, branch journey, all layouts, dragging nodes with Git unchanged, saved views, investigations, exports, palette, breadcrumbs, tutorial.

## Speed

Two processor cores, **no graphics card**, 1440×900. The pictures per second are those of software drawing. On a computer with graphics hardware they should be higher, but that was not measured.

| Repository | Shown | Opens in | Script per picture | Pictures per second |
|---|---|---|---|---|
| ripgrep, 2,422 commits | 79 groups (as it opens) | 2.3 s | 1.1 ms | 18 |
| ripgrep | every commit | 2.1 s | 1.5 ms | 17 |
| Redis, 21,310 commits | 971 groups (as it opens) | 2.6 s | 1.8 ms | 12 |
| Redis | every commit, 22,956 links | 2.9 s | 2.9 ms | 9 |

The graph data of Redis takes 450 ms the first time and 39 ms afterwards.
