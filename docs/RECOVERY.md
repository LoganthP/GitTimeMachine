# Recovery safety

Recovery always follows the same steps: choose files, choose a destination, preview, confirm, write, verify, log.

## Destinations

| Destination | Where files go | Needs |
|---|---|---|
| New recovery folder (default) | `recovered/<repository>/<date-time>/` | nothing |
| Folder you name | `recovered/<your folder>/` | nothing |
| Back into the repository | the working files | `GTM_ALLOW_WORKTREE_RESTORE=true`, `GTM_REPOS_MODE=rw`, and typing the repository's name |

Every file can also be downloaded in the browser.

## Guarantees

- **The preview writes nothing.** It lists each target, its size, its SHA-256 and what would happen. It is valid for 15 minutes and for one use.
- **Existing files are kept.** On a conflict the default is a new name such as `notes.recovered-1a2b3c4d.txt`. You can choose to skip instead.
- **Replacing is a deliberate choice.** You select it, type the repository's name, and the existing file is first copied to `recovered/backups/<repository>/<date-time>/`. If that backup cannot be written and read back, nothing is replaced.
- **Uncommitted changes are pointed out** in the preview.
- **A file that changed after the preview is left alone.** The existing file is hashed in the preview and again just before writing.
- **Writes are atomic.** Content goes to a temporary file, is flushed to disk and then moved into place. New files use a move that fails if the name is taken.
- **Every file is verified.** It is read back from disk and must match both the SHA-256 and the Git object name of the original.
- **Git itself is untouched.** The index, HEAD, branches, tags and objects are never written. There is no reset, checkout, clean or delete in the code. A restored file shows up as an ordinary uncommitted change.
- **Everything is logged,** including skipped and failed files: source commit, destination, time, outcome, checksum and backup.

## Paths

Destinations are plain relative paths. Refused: absolute paths, `..`, backslashes, drive letters, control characters and anything named `.git`. Folders are opened one at a time without following symbolic links, so a link cannot redirect a write, even if it appears after the preview.

## Special files

- **Symbolic links** are recovered as text files that hold the link's target, never as links.
- **Git LFS pointers** are recovered as pointers. The large file is not in Git.
- **Submodules** cannot be recovered. Their files live in another repository.
- **Line endings** are those stored in Git, usually LF.

## What cannot be found

The search covers commits that a branch, remote branch, tag or HEAD reaches. It cannot find files that were never committed, commits that nothing points at any more, objects that Git has garbage-collected, or history missing from a shallow clone. For a commit lost by a reset, look in `git reflog` or `git fsck --lost-found` in the original repository, give it a branch, and refresh.
