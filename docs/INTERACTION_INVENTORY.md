# Interaction inventory

PASS means a browser test used the control in the running container, the request reached the server, the answer was compared with Git or with the expected state, and the page showed it. The tests are in `e2e/app.spec.ts` and `e2e/observatory.spec.ts`. UNVERIFIED means that no test proves it.

## Library and shell

| Control | Request | Result | Status |
|---|---|---|---|
| Import from mounted folder | `/discover`, `POST /repos`, `/jobs` | Overview opens | PASS |
| Open the sample, Take the tour | `POST /repos/sample` | Marked as sample data, six steps, ends | PASS |
| Clone an address | `POST /repos/clone` | Private address refused with reason | PASS |
| Clone a private repository | the same with token | Tested against a local server by script, not through the form | PARTIAL |
| Choose a bundle or ZIP | `POST /repos/upload` | Bundle imported, ZIP with history imported, source ZIP explained, wrong file refused | PASS |
| Rescan | `/discover` | List reloads | UNVERIFIED |
| Remove | `DELETE /repos/{id}` | Leaves the list, files stay | PASS |
| Six areas and all views, Back | | Right view, no error | PASS |
| Refresh history | `POST /refresh`, `/jobs` | New commit appears | PASS |
| Fetch from server | `POST /refresh` with `fetch` | Tested in the server suite, not through the dialog | PARTIAL |
| Search and commands | `/search` | Files, people, tags, hashes, commands | PASS |
| Theme button, Settings | browser storage | Survives reload | PASS |
| Notebook: places, investigations, notes, recovery list | `/saved` | Same address and content return | PASS |
| Strip under the views | | Moment carried from Files to a file | PASS |

| Breadcrumbs, Back with its target, forward | | Right address and state | PASS |
| Keys 1 to 6 | | Areas and their views | PASS |
| Tabs keep filters and the chosen commit | | Checked across Commits, 3D, Files, Archaeology, Graph | PASS |
| Palette: scopes, approximate letters, second action, recent commands | `/search`, `/saved`, `/capsules` | | PASS |
| Palette: time capsules, people as results | the same | Capsules not covered by a test | PARTIAL |

## 3D Observatory

| Control | Compared with | Status |
|---|---|---|
| Nodes and connections, three repositories and 4,200 commits | `rev-list --all --parents` | PASS |
| Turn, move, zoom, limits of zoom, reset, fit, four camera positions, camera after reload | camera position | PASS |
| Pointing, choosing, clearing with empty space and Esc, Ctrl and Shift | `git log` | PASS |
| Inspector: hashes, people, parents, children, tags, files, diff, counts, stays while zooming | `log`, `diff-tree`, `ls-tree` | PASS |
| Trace ancestry, Show descendants, Its line | `rev-list`, `merge-base` | PASS |
| Way into main | only that it lights up a part | PARTIAL |
| Choosing a connection, Open diff | parent hashes | PASS |
| Several nodes: shared ancestor, files, comparison, Investigate, notes | `merge-base`, `diff` | PASS |
| Filters: author, branch, kind, merges, tags, message | `rev-list --count` | PASS |
| Filters: file path, days | that they narrow and clear; hiding compared with the count | PARTIAL |
| Fold, unfold, show only, hide a line, Show the full graph | lines and links of the graph | PASS |
| Replay: restart, previous, next, position, day, speed, play, pause, end, from here | parents first, messages | PASS |
| Commits of the same second | a made-up history | PASS |
| Branch journey | leaves and joins | PASS |
| Layouts, colours, names, links, depth, pauses | picture changes, links do not | PASS |
| Dragging nodes in the free layout | refs, HEAD and status unchanged | PASS |
| Saved views, investigations | selection, filters, layout, camera | PASS |
| PNG, SVG, JSON | file type, tag names, links equal Git | PASS |
| Keys, tutorial, skipping it | | PASS |
| Touch: turn, pinch, tap | emulated | PASS |
| Without WebGL, driver lost, Try 3D again | | PASS |
| Leaving and returning 30 times | graphics objects | PASS |
| Orbit and clusters, toolbar switches for groups and names, light, thickness, centring, replay by month and tag | picture, links, Git tags | PASS |
| Replay by day and week | | UNVERIFIED |
| Minimap: pressing it | | UNVERIFIED |
| Follow switch, wide inspector | | UNVERIFIED |

## Views

| View | Controls used in tests | Compared with | Status |
|---|---|---|---|
| Overview | All figures, calendar days | `rev-list`, `ls-tree` | PASS |
| Chronoscope | First, previous, play, pause, next, latest, slider, date, speed, branch, first parents, arrows, click, drag and wheel on the scope, strata cells, changes, unknown commit | trees of commits | PASS |
| Theater | Play, milestones, slider, speed, full screen, Inspect, reload | `ls-tree` at every stop | PASS |
| Theater | Date and branch choice | | UNVERIFIED |
| Graph | Selection, ancestors, descendants, branch, filters, zoom, position in the address | parent links | PASS |
| Constellation | Calendar and commit order, growth, speed, selection, pointing, ancestry, type and author filters, drag, zoom, tilt, reset, on to 3D | `rev-list` counts | PASS |
| Constellation | Message, path, branch and day filters, turning the tilted view | | UNVERIFIED |
| Branches | List, selection, What it changed | `rev-list --left-right`, `merge-base` | PASS |
| Commits | Message, author, hash, file, date, branch, type, open a diff | `git log` | PASS |
| Files | Folders, search, history with renames, line origins, recover | `git show`, `git blame` | PASS |
| Archaeology | Path search, folder, deleted file, unknown path, arrows | `git log --follow` | PASS |
| Impact | Open an importing file | import lines in the file at that commit | PASS |
| Compare | From, to, swap, files, folding, uncommitted changes, patch | `git diff` | PASS |
| Since then | Tag, days, CSV, See every line, date before the first commit | `git diff`, `rev-list` | PASS |
| Evolution | Person, folder, clear, size choice, open folder, up, drag over time, CSV | `git log --numstat` | PASS |
| Architecture | Links and files, compare, layers, colour, types, folder path, look inside, selection, history, zoom, reset | import lines, `ls-tree`, `log --follow`, `git diff` | PASS |
| Architecture | Dragging the picture, double click on a folder, import circles by press | circles by unit test | UNVERIFIED |
| Health | Open evidence | | PASS |
| Recovery | Search, preview, dry run, confirm, conflict choices, backup, log, refusal on a read-only mount | bytes and SHA-256 | PASS |
| Time capsules | Create, compare, edit, Markdown, delete, survives restart | tags and refs unchanged | PASS |
| Storyboard | Captions, remove, add, title, save, reload, HTML, Make a film | | PASS |
| Storyboard | Delete a storyboard | server suite only | PARTIAL |
| Journey video | Shape, size, length, cancel, render, download in three shapes | picture size and length of the file | PASS |
| Journey video | Branch, last commit, author names, WebM | | UNVERIFIED |
| Reports | Every download link, author filter, HTML report | `rev-list` | PASS |
| Two repositories | Unrelated pair, related pair | | PASS |
| Settings | Theme, comparisons, motion, times, join and separate people, clear cache, rebuild index | author data in Git unchanged | PASS |
| Settings | Reset preferences | | UNVERIFIED |

## States

| State | How it was produced | Status |
|---|---|---|
| Loading | Answers delayed by 1.2 seconds on four views | PASS |
| Empty | Repository without commits, history without signals, filters without matches | PASS |
| Error | Lost connection with Try again, unknown names, unknown repository, unknown view | PASS |
| Damaged, shallow, detached | 15 views opened for each | PASS |
