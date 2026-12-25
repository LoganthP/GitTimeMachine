# Advanced features

Everything is calculated from Git objects on your computer. Where something is a guess, the interface says so.

| Module | Shows | Based on |
|---|---|---|
| **Chronoscope** | Every commit under a lens, real parent lines, branches, tags, capsules, changed lines; strata and diff below | commit graph, trees |
| **Theater** | The project growing file by file, with authors, changes and milestones | exact file changes along the first-parent line. A merge brings its whole branch |
| **3D Observatory** | The commit graph in space: groups, focus, inspector, replay, branch journeys, several commits investigated together, saved views. See [GRAPH_3D_IMPLEMENTATION.md](GRAPH_3D_IMPLEMENTATION.md) | commit graph, commit times |
| **Constellation** | Every commit on a clock of the calendar, one ring per week, month, quarter or year, or in commit order; growth over time, ancestry, filters, flat or tilted | commit graph, commit times |
| **Branches** | Where branches left and joined, ahead and behind, past merges of deleted branches | merge bases, merge messages for names of deleted branches |
| **Archaeology** | The life of a file or folder: changes, people, earlier names, members, connections | file events with renames followed |
| **Impact** | Changed folders, files that import them, one step further, nearby commits, branches | see below |
| **Since then** | Two versions or two days compared, in sentences and numbers | tree comparison, commits between |
| **Evolution** | Treemap, lines over time, weekday and hour, people, hotspots, filters, CSV and JSON | file events, author's own clock |
| **Architecture** | Files on a ring joined by imports, or filling a disc by folder, compared with an earlier version. See [ARCHITECTURE_VIEW_IMPLEMENTATION.md](ARCHITECTURE_VIEW_IMPLEMENTATION.md) | see below |
| **Health** | Signals with their rule and evidence, state of the data | file events, branches, object checks |
| **Time capsules** | Named moments with notes, tags, comparison, Markdown and JSON | stored in the application's database, never in Git |
| **Storyboard** | A few scenes of the history with your captions, HTML export, hand-over to the film | first, last, tagged, merged and largest commits as a suggestion |
| **Journey video** | A film in 16:9, 9:16 or 1:1 as MP4 or WebM | same drawing code as the preview |
| **Notebook** | Saved places and investigations with notes and recovery lists | the address of the view |
| **Two repositories** | Size, rhythm, shared paths and identical contents | object ids. Shared history is claimed only when commits are shared |

## Confirmed and inferred

- **Import statement.** The line exists in the file at that commit, and it names a file of the same tree. File and line number are shown.
- **Guessed target.** The import uses an alias such as `@/`. The most likely file is shown and marked as guessed.
- **Changed together.** Two files kept changing in the same commits. The commits are listed. This is a pattern, not a dependency.
- **Possible reach.** Files that import an importer. Nothing more is claimed.

Imports are read from JavaScript, TypeScript, Vue, Svelte, Python, Rust, C, C++, Go, Java, Kotlin, CSS and HTML. No code is executed.

## Journey video and Remotion

The film is a [Remotion](https://remotion.dev) composition, rendered frame by frame in the browser with WebCodecs. No paid service is involved, and nothing is uploaded. Remotion has its own licence: it is free for individuals and small companies, larger companies need a licence. Check https://remotion.dev/license before you use it at work.

## Joined identities

Settings lists the names and addresses found in a repository and suggests likely matches. Joining changes how this application counts. The commits stay as they are.
