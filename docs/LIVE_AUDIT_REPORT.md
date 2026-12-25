# Live audit, 25 December 2026

This audit led to version 2.0.0. The audit of 2.0.0 itself, which led to 2.1.0, is [PRECISION_AUDIT_REPORT.md](PRECISION_AUDIT_REPORT.md).

This is the state of the application as it was found, before the redesign. Every line says how it was checked. The audit of the day before is in [history](history/2026-12-24-audit.md).

## What was inspected

| Place | Result |
|---|---|
| http://localhost:8083 | Opened in a browser on the owner's computer. Version 1.0.0, libgit2 1.9.8, restoring into working files switched off. Four repositories: IconMorph, Koi-Dashboard, ClipMorph and the Orrery sample. None out of date. |
| https://queries-follows-also-harmony.trycloudflare.com | Answers 401 and asks for a password. The gateway configuration passes signed-in visitors to the same container as localhost. The screens behind the password were **not** opened in this audit, so they are UNVERIFIED here. |

The three real repositories were also cloned from GitHub and compared with Git's own output. HEAD and the counts matched those on localhost.

## IconMorph, checked against Git

| Question | Answer from Git | Shown by the app | Verdict |
|---|---|---|---|
| Commits | 38 reachable, all on HEAD | 38 | Correct |
| "Counted at 29 commits" | 29 commits on the first-parent line | 29 | Correct number, misleading label. It is the number of points at which files were counted. |
| Merges | 4 | 4 | Correct |
| Files and size at HEAD | 238 files, 4,037,189 bytes | 238, 3.9 MB | Correct |
| File changes | 238 added, 32 modified | 270 | Correct |
| Branches ahead and behind | 0/15, 0/30, 0/33 | the same | Correct |
| Contributors | 33 commits from one address, 5 from a second one | 2 people | Two addresses of what may be one person. Git cannot tell. |
| Days | 15 on 27 November, 23 on 19 December in the author's time zone | Overview the same, Studio 15, 21 and 2 | **Defect.** Studio counted UTC days, Overview the author's days. |

No statistic was changed to make figures agree. The label was reworded, one rule for days is used everywhere, and identities can be joined by hand.

## Defects found, and what became of them

| Priority | Finding | Outcome |
|---|---|---|
| P0 | One missing object in a repository stopped the whole import | Fixed. Everything readable is imported, gaps are listed under Health. |
| P0 | A shallow clone that was deepened later never got its older commits | Fixed. |
| P0 | Two views disagreed about the day of a commit | Fixed, author's day everywhere. |
| P1 | Moving between commits had lost its transition and showed an empty stage | Fixed. The old picture stays until the new tree has arrived and is never labelled as the new one. |
| P1 | Studio pages were lists of buttons: no real heatmap or treemap, imports from at most 40 JavaScript files | Replaced, see [ADVANCED_FEATURES.md](ADVANCED_FEATURES.md). |
| P1 | A year-long calendar for histories of a few weeks | The calendar covers the project's own lifetime. |
| P1 | The video player logged security errors and a licence warning | Fixed for the preview. One blocked request remains during rendering, see [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md). |
| P2 | Generic cards, a hero without content, tools hidden behind a Studio button | Redesigned, see [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md). |

## Modules missing at the time

Theater, Constellation, Archaeology, Impact, Branch observatory, Health, Storyboard, saved places and investigations, repository comparison, guided tour, joined identities, cache controls, HTML report. All exist now.
