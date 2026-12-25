# Precision audit, 25 December 2026

Version 2.0.0 as it was running before the refinement, what was wrong with it, and what became of each point in 2.1.0. "Seen" means looked at in the running application on the owner's computer, "code" means read in the source, "test" means shown by a program.

## What was inspected

| Place | Result |
|---|---|
| http://localhost:8083 | Version 2.0.0, healthy. Six repositories: NotchFlow, SpaceML, the Orrery sample, IconMorph-history, Koi-Dashboard, ClipMorph. All up to date. |
| https://shelter-contributors-breach-dispatched.trycloudflare.com | Answers 401 and asks for a password. That is the access control it should have. The screens behind it were not opened, so they are **UNVERIFIED**. |
| The project folder | Identical to the delivered 2.0.0, apart from `.env`. |

SpaceML, NotchFlow and the others were cloned from GitHub for the work, together with ripgrep (2,422 commits) and Redis (21,310). No test ran against the owner's repositories.

## Findings

| # | Priority | What was found | Evidence | Fixed by | Verified by |
|---|---|---|---|---|---|
| 1 | P0 | There was no 3D graph. The constellation is a flat canvas that can be tilted. | seen, code | 3D Observatory on WebGL, see [GRAPH_3D_IMPLEMENTATION.md](GRAPH_3D_IMPLEMENTATION.md) | `e2e/observatory.spec.ts` |
| 2 | P0 | The tabs did not carry the chosen commit or the filters. Only links inside a view did. The report for 2.0 said more than was true here. | seen, code | Every tab opens its view as it was left, with the commit being followed | `navigation: breadcrumbs, back…` |
| 3 | P1 | Two scroll bars side by side on the overview | seen | One scroll area per page | sizes run |
| 4 | P1 | The treemap of SpaceML had a large hole. The browser drew 900 tiles, the server listed 1,500 of 4,052 files, and neither said so. | seen, code | The server counts the remaining files per folder. They are drawn as "2,122 more files". | seen on SpaceML |
| 5 | P1 | The palette matched only exact pieces of text, and knew nothing of capsules, investigations, comparisons or the graph | seen, code | New palette, see below | two palette tests |
| 6 | P1 | No breadcrumbs, and no way back inside the app | seen | Breadcrumbs, and a Back button that names its target | navigation test |
| 7 | P2 | Overview, home and evolution were loosely spaced. On 1366×768 the figures and the calendar did not fit together. | seen | One vertical rhythm, see [UI_REFINEMENT_REPORT.md](UI_REFINEMENT_REPORT.md) | pictures |
| 8 | P2 | Filter rows broke in the middle of a date range | seen | Dates stay together, fields are narrower | seen at 1366 |
| 9 | P2 | A recovery result did not lead back to its commit | code | Links to the commit, the 3D graph and the life of the file | code; not covered by a test |

## Defects found while building, also fixed

- Pressing twice on a commit missed it, because the first press opened the inspector and the picture moved. The second press now means what the first one hit, and the camera steps back by the width the panel takes.
- Clearing the filters left the old text in the fields, and the next filter was combined with it.
- The menu with the camera positions was cut off by its own frame.
- "Resume saved investigation" said that there was none if it was pressed before the list had arrived.
- On tablets and phones the list of lines covered the graph when the view opened.
- Dimmed commits were nearly invisible in the light theme.
