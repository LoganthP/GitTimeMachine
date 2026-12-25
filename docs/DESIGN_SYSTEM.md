# Design system: Chronoscope

**Idea.** Time is the frame of the application, not one page of it. A strip with the whole history sits under the views, and the moment you pick there stays with you from Files to Impact to Architecture.

## Colour means time

| Token | Meaning |
|---|---|
| cyan | the chosen moment, and what has just changed |
| indigo | recent past, history lines |
| graphite (`--old`) | long ago |
| violet | merges |
| amber | tags, names, things to look at |
| green, red | added, removed |

Colour is never the only sign: states also have a word, a letter or a shape. Tokens live in `frontend/src/index.css`, once per theme. Canvas views read the same tokens through `parts/canvas.ts`.

## Surfaces

- **Ground** `.ambient`: graphite or neutral light, with a very faint glow at two corners.
- **Well** `.well`: a sunken stage. Holds one instrument, such as the scope or a map.
- **Glass** `.glass`: only for things that float above content, namely the top bar, the strip, the notebook and canvas controls.
- **Panel** `.panel`: menus, dialogs and code.

Sections are separated by space and one thin line. There are no nested cards.

## Space

Blocks are 4, 8, 12, 16, 20, 24, 32 or 40 px apart. A page has 20 px above, 24 px at the sides and 40 px below (`.page`), 24 px between sections and 32 px between columns. A view either fills the window and scrolls inside, or scrolls as one page. Never both.

## Type

Geologica for text, Commit Mono for hashes, paths and code. Large figures and dates are thin (`.figure`, weight 200). Labels are sentence case.

## Navigation

Two rows: six areas (Observe, Explore, Investigate, Measure, Recover, Tell) and the views of the chosen area. Below 1024 pixels both rows become one that scrolls. Old addresses still work.

The second row starts with Back and ends with breadcrumbs. A tab opens its view as it was left, with the commit being followed. Panels never lock the picture behind them.

## Motion

| Use | Tool | Length |
|---|---|---|
| Menus, panels, lists | Motion | 150 to 280 ms |
| Travel between commits, strata | GSAP | 260 ms for a step, 700 ms for a jump |
| 3D graph: camera, groups opening, lines arriving at merges | Three.js, one clock | 260 to 850 ms |
| Growth rings, constellation tilt | canvas, one clock | playback speed, 600 ms |
| Theme change | View Transition from the pressed button | where the browser supports it |

Motion never holds back a click: a new action replaces the running one. With "reduce motion", in the system or in Settings, pictures change at once and nothing fades or slides.

## Signature forms

- **Scope**: a line of commits under a lens. Steps are wide at the chosen commit and close up towards both ends, so all history is always visible.
- **Growth rings**: every file has one fixed place for the whole history. Distance from the centre is order of appearance, direction is folder. Used in Theater, Overview, Storyboard, capsules and the film.
- **Observatory**: commits as lit balls on a cord that winds outwards round a hill, side lines swinging out and back, violet rings for merges, amber stones for tags, a cyan ring for HEAD. No glow except on what is chosen.
- **Star map**: one ring is one unit of the calendar.
- **Disc and ring**: folders as directions, files as dots, imports as curves inside.
- **Strata**: the tree of one commit, one layer per folder.
