# Git support and limits

## Supported

Normal and bare repositories, any number of branches, remote branches and tags, merges with any number of parents, several root commits, detached HEAD, renames, copies of files changed in the same commit, binary files, Unicode names and Git bundles (v2, and v3 with SHA-1).

## Supported with a notice

- **Shallow clones:** history starts at the first commit that is present, whose files all appear as added.
- **Submodules:** shown in the tree, never fetched.
- **Git LFS:** pointers are recognised. The large files are not downloaded.

## Limits

- Linked worktrees (`git worktree add`) usually store the path of their main repository as it is on your computer, which does not exist in the container. Import the main repository instead; it holds all the branches.
- SHA-256 repositories are not supported.
- Reftable repositories, partial clones and bundles made with a filter are not supported.
- A ZIP is imported when it holds a `.git` folder or a `.bundle` file. Only commits, files and names are read from it; settings and hooks are left out. A ZIP of source code alone has no history, and the app says so.
- Rename detection is Git's own similarity guess (50 percent). In commits with more than 400 renamed files it is limited to exact matches.
- File history follows one path backwards. When a file was renamed on one branch and changed under its old name on another, the older path's parallel changes can be missing.
- Merge commits list only files that differ from every parent, like `git log -c`. The commit details show the full difference from any one parent.
- Line origins are limited to files up to 2 MB, and cannot be cancelled while they run. Long histories of big files can take many seconds.
- Differences over 5 MB per file are treated as binary. Text over 2 MB is offered as a download.
- The strata view shows up to 4,000 files, most recently changed first, and 400 deleted files.
- File names that are not valid UTF-8 are listed but cannot be opened.
- Contributors are counted by e-mail address. `.mailmap` is not applied.
- Filters set in `.gitattributes` other than line endings are never run, because they are commands.
- Working files are read with `core.autocrlf=input`, so Windows line endings alone do not count as a change.

## Size

The index keeps commit links and changed paths in memory. In our test, 20,000 generated commits were indexed in about 4 seconds on two CPU cores. Repositories the size of the Linux kernel were not tested.
