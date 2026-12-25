# Interface refinement

## 2.2.0: the graphs, following the five pictures

| Picture | What was wrong | What changed |
|---|---|---|
| 1, growth preview | good, kept | The same idea of growth now runs in the 3D graph and the constellation |
| 2, disc of folders | Names lay on top of each other | Names make room for each other. The disc is also a picture of the architecture view, where every dot can be chosen |
| 3, architecture | A ring with nothing in it when there are no imports, slanted names, an inspector with a paragraph of help | Opens as a filled disc in that case, upright names in two columns, an inspector with facts, types, circles, history. See [ARCHITECTURE_VIEW_IMPLEMENTATION.md](ARCHITECTURE_VIEW_IMPLEMENTATION.md) |
| 4, 3D observatory | A flat line of balls with thin threads | Winds round a hill, solid curved links, groups that show their commits, growth and light. See [GRAPH_3D_IMPLEMENTATION.md](GRAPH_3D_IMPLEMENTATION.md) |
| 5, constellation | About thirty names across the picture, broken links, rings without meaning | One ring is one week, month or quarter, so a direction always means the same part of it. Smooth links, dates on the rings, names beside the map, growth over time, search. Commit order is still there for histories with very busy days |

**Navigation.** The code of a view is fetched when the pointer reaches its tab, so it opens without an empty moment. Keys 1 to 6 go to the areas, the same key again to the next view. 2D and 3D form one switch.

**Room.** The list of lines shows whole names and the number of commits on the right. The buttons that hid behind them no longer take room. Groups and names have their own buttons in the toolbar of the 3D graph.

## 2.1.0

The design of 2.0 stays: colour carries time, violet marks merges, amber marks names. This round removed space that said nothing and made the way through the application continuous.

### Spacing

| Where | Before | Now |
|---|---|---|
| Edge of a page | 26, 28 and 60 px | 20, 24 and 40 px |
| Between sections | 36 to 56 px, different per view | 24 px, 32 px on the start page |
| Between columns | 48 to 64 px | 32 px |
| Widest page | 1400 px | 1520 px |
| Overview, 1366×768 | Figures and rings only | Figures, rings and nearly all of the calendar and the growth line |
| Treemap | 460 px with a hole | 420 px, every file accounted for |

Distances between blocks come from 4, 8, 12, 16, 20, 24, 32 and 40 px. Inside small controls, some 6 and 10 px remain.

### Finding the way

- **Second row.** Back, the views of the area, and breadcrumbs. Every crumb is a link: repository, area, view, folders of a path, the chosen commit.
- **Back** names its target and is switched off when it would leave the application.
- **Tabs remember.** A view opens as it was left in this browser tab, and the chosen commit goes along to every view that can show one. Pressing the tab of the open view returns it to its starting state.
- **Graph and 3D** switch into each other with the same commit. Commit details have "Show in 3D". A recovery result leads to its commit, to the graph and to the file's life.
- **Panels** can be closed with a button. In the 3D graph Esc clears step by step.

### Palette

`Ctrl K` or `/`. It finds repositories, views, commits, branches, tags, files, deleted files, earlier paths, people, time capsules, investigations, saved places, recent comparisons, recent graph selections, and whatever the open view can do. Letters may be left out: `lgtime` finds `light-time`. Tab narrows the search to one kind. Ctrl Enter does the second thing, for example opening a commit in 3D. Commands that need a chosen commit say so.

### Motion

Motion shows a change: a group opening into its commits, a line arriving at its merge, the camera going to what was asked for. With reduced motion, in the system or in Settings, all of these jump.
