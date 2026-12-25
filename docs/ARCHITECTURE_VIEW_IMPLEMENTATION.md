# The architecture view

Measure, Architecture. Address: `/r/<repository>/architecture`.

## Two pictures of one tree

**Links.** Files stand on a circle, grouped by folder. Curves inside join files that import each other, gathered towards the middle. A bar outside each file shows its size. Above 420 files, each point is a folder; double click one to look inside.

**Files.** The same tree as a filled disc. Every folder has a sector, every file is one dot, larger if it holds more. Rows run from subfolder to subfolder. This picture opens by itself when a version has no imports, instead of an empty ring. Colour shows what changed lately, the type of file, or the size.

Files glide from one picture to the other, into a folder, and from one version to the next. With reduced motion they jump.

## What is known and what is guessed

| Shown as | Means | Source |
|---|---|---|
| Solid line | One file names the other in an import statement | the line number is given |
| Dashed grey line | The import goes through an alias, its target was guessed | "Guessed from an alias" in the inspector |
| Dashed amber line | The two often changed in the same commits | a pattern in history, never called a dependency |
| Green and red | Imports that appeared or went away since the version compared with | both versions are read |

Read are JavaScript, TypeScript, Python, Rust, C, C++, Go, Java, Kotlin, CSS and HTML. Import statements are found by their form, not by running a compiler. Imports put together at run time are not seen.

## Inspector

- **Nothing chosen:** files, folders, size, types of file (press one to light it up), most connected files with links in and out, circles of files that import each other, folders, largest files, packages from outside.
- **A file:** size, last change with its author, number of versions, imports and importers with line numbers, files that often changed with it, and ways to open it, see its life, see the impact of its last change or compare it.
- **A folder:** its size, what it needs from outside, who needs it, its largest files, and a way inside.

## Handling

Point for a hint, press to choose, press a name or a band outside to choose a folder, double click to go in. Wheel to zoom, drag to move, `0` for everything, Esc one step back. Names stand upright in two columns beside the picture, joined by thin lines, and do not cover each other.

## Parts

| File | Task |
|---|---|
| `backend/src/deps.rs`, `insight.rs` | Import statements, comparison, files that change together |
| `frontend/src/radial.ts` | Ring, disc, circles of imports. Pure functions with tests |
| `frontend/src/parts/names.ts` | Two columns of names, also used by the constellation |
| `frontend/src/views/Architecture.tsx` | Drawing, movement, inspector |

It is drawn on a flat canvas. The picture is a plane by nature, and text stays sharp.
