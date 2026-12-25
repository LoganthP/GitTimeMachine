# Architecture

```
Browser (React, TypeScript)
   |  JSON over HTTP on localhost:8083
Server (Rust, Axum)
   |-- gitops      reads Git objects through libgit2
   |-- indexer     writes commits and changed files to SQLite, in the background
   |-- index       the same data as a compact in-memory graph
   |-- recovery    the only code that writes files for the user
   |-- ingest      clone, fetch, bundle import
   |-- netguard    decides which servers a clone may reach
```

## Backend

| Module | Responsibility |
|---|---|
| `registry.rs` | Finds repositories, assigns ids, opens them. The only place that turns an id into a path. |
| `indexer.rs` | Two passes: commit metadata, then changed files on several threads. Incremental, cancellable, resumable. |
| `index.rs` | Commit order, ancestry, lanes, file events, history and deletions. |
| `gitops.rs` | Trees, blobs, diffs, blame, refs. Read-only. |
| `recovery.rs` | Plan, execute, verify, log. |
| `insight.rs` | Everything behind Theater, Branches, Archaeology, Impact, Since then, Evolution, Architecture, Health and comparison of repositories. |
| `deps.rs` | Finds import statements and the files they name. Text only, nothing is run. |
| `observatory.rs` | Time capsules. |
| `exports.rs` | Overview figures and reports. |
| `ingest.rs`, `netguard.rs` | Remote access and imports. |
| `security.rs` | Host check, CSRF check, rate limit, headers. |
| `jobs.rs` | Progress and cancellation of long tasks. |
| `api.rs` | Routes. Validates input and moves blocking work off the async runtime. |

**Commit order.** Every commit gets a number so that parents always come before children, with ties broken by date. Timeline positions, graph rows and ancestry all use this number. It is recalculated after each refresh.

**Two sources.** Lists, searches and statistics come from the index. Trees, file contents, diffs, blame and recovery always read Git objects directly.

**Deleted files.** For every path the newest event is a deletion and the path is missing from HEAD. The last content comes from the parent of the deleting commit.

## Frontend

| File | Responsibility |
|---|---|
| `strata.ts` | Layout and drawing of the strata view. No React, no network. |
| `views/TimeMachine.tsx` | Playback and the time travel transition, sequenced with GSAP. |
| `parts/Scope.tsx`, `parts/Rail.tsx` | The history under a lens, and the strip below the other views. |
| `rings.ts` | Growth rings: one fixed place per file for all time. |
| `film.tsx` | The Remotion composition. Draws with `rings.ts`. |
| `nav.ts` | Areas, views, and which part of an address holds the moment. |
| `parts/Notebook.tsx` | Saved places and investigations. |
| `observatory/` | The 3D graph: model, WebGL engine, inspector, minimap. See [GRAPH_3D_IMPLEMENTATION.md](GRAPH_3D_IMPLEMENTATION.md). |
| `parts/Palette.tsx`, `parts/fuzzy.ts` | Search and commands. The open view adds its own through `useActions`. |
| `store.ts` | Address, trail for Back, what each view last showed, preferences |
| `views/Graph.tsx` | SVG graph. Only visible rows are drawn. |
| `parts/Diff.tsx` | Virtualised diff with folding. |
| `store.ts` | Preferences, recovery list, routing. |

Playback loads the next commit's tree before it moves, so the picture never runs ahead of the data. Views live in the address bar, so any moment in history can be bookmarked.

## Choices that differ from the brief

- **highlight.js instead of Monaco.** The viewer never edits, and Monaco is several megabytes.
- **No Three.js.** Rings, constellation and architecture are drawn on 2D canvases, which keeps them sharp, light and quick to load. The constellation projects its own tilt.
- **Remotion in the browser, not on the server.** `@remotion/web-renderer` encodes with WebCodecs, so the container needs no browser and no ffmpeg.

**Damaged repositories.** Objects that cannot be read end the line of history they belong to or leave a commit without its changes. The table `damage` keeps the list for Health.
