# The 3D commit graph

Explore, 3D Observatory. Address: `/r/<repository>/observatory`.

## What it promises

- Every commit that a branch, remote branch, tag or HEAD can reach is a node. Every parent link is a connection, with an arrow from child to parent. Nothing else is ever drawn as a connection.
- A group stands for its commits. A connection between two groups exists only if a parent link exists between commits in them, and it counts how many. A test compares this for random histories at every level.
- When only a part is shown, parent links that lead out of it are counted next to the graph. They are never bent round to another commit.
- Moving, dragging and grouping change the picture only. The server has no route that writes to a repository for this view.

## What Git cannot say

- **The branch of a commit.** Git does not record it. A line follows first parents from HEAD, then from each branch, remote branch and tag, then from what merges brought in. A name taken from a merge message is labelled as such.
- **Order within one second.** Replay goes by commit time, parents first. Commits of the same second that do not descend from each other appear in one step, and the strip says how many.
- **Wrong clocks.** A commit dated before its parent still appears after it.

## Parts

| File | Task |
|---|---|
| `backend/src/scene.rs` | `GET /scene`: the graph in columns, lines, replay steps. `POST /group`: shared ancestors, branches and files of chosen commits. |
| `frontend/src/observatory/model.ts` | Groups, focus, ancestors, paths, positions. No drawing. |
| `frontend/src/observatory/engine.ts` | WebGL drawing, camera, picking, labels, replay, pictures. No React. |
| `frontend/src/observatory/links.ts` | Links as solid cords, bent, grown and lit on the graphics card |
| `frontend/src/observatory/spheres.ts` | Commits as lit discs that always face the viewer, two triangles each |
| `frontend/src/observatory/Inspector.tsx` | Panels for a commit, a group, a connection and several nodes |
| `frontend/src/observatory/Minimap.tsx` | The whole graph from the side, with the camera |
| `frontend/src/views/Observatory.tsx` | The view, its address, filters, replay, keys, tutorial |

A group is drawn as a seed head with one seed for each of its commits, up to sixty.

Three.js is used directly. React Three Fiber would add a layer between React and a picture that must not depend on React rendering, and force-directed graph libraries replace the order of history by their own.

## Looking

| Input | Effect |
|---|---|
| Left drag, one finger | Turn |
| Right drag, two fingers | Move |
| Wheel, pinch | Zoom to the pointer, within limits |
| Click, tap | Choose a commit, group or connection. Empty space clears. |
| Ctrl or Shift and click | Choose several |
| Double click | Bring a commit close, unfold a group |
| Arrow keys | Parent, child, nearest commit on another line |
| W A S D, Q E, + − | Move, turn, zoom |
| 0, R, F, I | Whole graph, reset, focus the selection, show only its line |
| Space, comma, full stop | Replay, step back, step on |
| Esc | Clear the selection, then show everything, then end the replay |

**Layouts.** All but one are computed from the history and are the same every time.

- **Orbit**, the one it opens in. The history winds outwards round a hill: first commit on top, present in front. Branches swing out of the main line where they leave and back where they join, so a merged branch is an arch and an open one a loose end. Dates stand along the way.
- **Clusters.** Each period of the main line and each branch is a coil of its own. Branches stand beside the period they left.
- **Timeline** and **lanes**: along one axis. **Helix**: rising. **People**: depth separates who made the commit. In timeline, lanes and people, parents stand before their children.

 Free lets connections pull and nodes push, up to 900 nodes. Only there can nodes be dragged.

**Groups.** Every commit, side lines folded, quiet stretches folded too, or periods of the main line. Single groups open and close by hand. Up to 400 commits everything is open, above that side lines are folded, above 1,200 the main line is shown in periods.

**Address.** Selection, filters, layout, groups, hidden lines, camera and replay position are all in it. Reload, Back, saved views and investigations therefore return the same picture.

## Links

A link leaves its parent in the direction history runs and arrives at the child the same way, so neighbouring links meet without a corner. It has a thickness in space, never less than about a pixel on screen, and its ends lie inside the commits. Long links follow the winding of the history; those that would circle it more than once take the short way over the hill. A test walks along every curve and checks that it touches both commits and has no hole.

A chosen commit brightens its links and fades the rest. Two or more chosen commits light the path between them, if one exists.

## Movement

| When | What moves |
|---|---|
| Opening | The history grows from its first commit in about two seconds while the camera swings into place |
| Replay | A new commit comes out along its link from its parent. When a merge arrives, a light runs down the second line and a ring spreads |
| Follow, during replay | In orbit and clusters the picture opens up so that all that exists stays in view. In the other layouts the camera follows the newest commit |
| Grouping, filtering, another layout | Commits glide to their new place and settle, out of the group they were in or into it. Links bend with them |
| Choosing | The commit moves to the centre. Can be switched off under Display |
| Resting | A light runs slowly along the links, from parent to child. Can be switched off, and stops by itself if the computer draws too slowly |

With reduced motion, in the system or in Settings, all of these jump and nothing moves at rest.

Replay goes by commit, day, week, month or tag.

## Speed

Commits, rings, tags and arrows are drawn as instances and connections as one object, so the number of draw calls does not grow with the history. At rest only the light on the links is drawn anew, about thirty times a second. Positions are computed when the groups or the layout change, not when React renders. Figures are in [GRAPH_INTERACTION_TEST_REPORT.md](GRAPH_INTERACTION_TEST_REPORT.md).

## Without WebGL

If WebGL is missing, or the graphics driver gives up while the view is open, the two-dimensional graph appears in its place with the same commits and links, and a button to try again.
