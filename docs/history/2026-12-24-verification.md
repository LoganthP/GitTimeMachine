# Verification report

Date: 24 December 2026. Version 1.0.0. Checked in a Linux container host with 2 CPU cores, Docker 29.10.2, Compose 5.8.1, Rust 1.97, Node 22 and Chromium.

## Result

| Suite | Passed | Failed |
|---|---|---|
| Server, against repositories built with `git` | 26 | 0 |
| Interface units | 12 | 0 |
| Browser tests on the running container, read-only mount | 28 | 0 |
| The same tests, writable mount | 28 | 0 |
| Private clone and hostile redirect | 8 checks | 0 |

These are the results of the final run. Problems found on the way are listed under "Bugs found and fixed".

## Docker

- The image builds from the `Dockerfile` (141 MB on disk) and becomes healthy.
- For this check only, the base images were given the certificate of the test network's proxy, and the build used the host's network. The `Dockerfile` itself was used unchanged.
- The page, the API and the health check answer at **http://localhost:8083**, published on 127.0.0.1.
- After a restart, imported repositories, the index and the recovery log were still there.
- The server process runs as user 1000 with no capabilities and a read-only file system.
- `docker compose stop` and `restart` shut the server down cleanly.
- No error lines in the log during any run.

**Not checked:** the application was not started on Windows or macOS, or with Docker Desktop.

## Features

| Module | Status | Checked by |
|---|---|---|
| Overview | done | figures compared with `git rev-list`, `git ls-tree`; every total opens its view |
| Time Machine | done | position, message, tree and file count at real commits during stepping, playing, scrubbing and date jumps |
| Graph | done | parent links equal `git rev-list --parents`; ancestry equals `git rev-list`; criss-cross and three-parent merges |
| Commits | done | every commit's fields and line counts equal `git show`; all filters |
| Compare | done | totals equal `git diff --numstat`; both files rebuilt from the shown lines; the exported patch reproduces the exact Git tree |
| Files | done | content, sizes, last change and `--follow` history equal `git` |
| Deleted files | done | commit, blob and versions equal `git log --diff-filter=D` |
| Recovery | done | see below |
| Line origins | done | every line equals `git blame` for four files |
| Search and commands | done | all result types; keyboard only |
| Reports | done | every download opened; the JSON holds the same commits as `git rev-list` |
| Replay video | done | a WebM recorded from the repository; checked for format and size, not frame by frame |
| Import | done | mounted, bare, empty, shallow, detached, LFS, submodule, bundle, ZIP explanation, sample |
| Clone | done | public repositories from GitHub, a private one with a token from a local HTTPS server, wrong token, missing repository, cancel |

## Real repositories

| Repository | Commits | Indexing |
|---|---|---|
| ripgrep | 2,422 | 1.4 s |
| rust-lang/log (cloned in the app) | 1,042 | included in the clone |
| 20,000 generated commits | 20,000 | 3.9 s; views answered in under 0.2 s |

## Recovery and security

- Recovered files matched their Git blob by `git hash-object`: text, binary and Unicode names.
- The preview wrote nothing. Execution without confirmation, without the typed name, or with a used preview was refused.
- An existing file was never replaced without the choice and a backup. A file changed or created after the preview was left alone.
- HEAD and the index file were byte for byte the same after a restore.
- Refused: `..`, absolute paths, drive letters, backslashes, `.git` in several spellings, links in the destination, a link into `.git/hooks`, and a folder swapped for a link after the preview.
- Refused: repositories that point outside the mounted folder, foreign host names, foreign origins, oversized requests, too many requests.
- Hooks and configured filters did not run.
- 17 unsafe clone addresses were refused. A redirect to a private address was refused before any contact. The token was found in no file and no log line.
- Automated WCAG 2 A and AA rules found no violation on 11 screens in both themes. This does not replace a test with a screen reader.

## Bugs found and fixed

1. Files with only Windows line endings showed as changed in working-file comparisons.
2. A refresh that finished in under a second did not update the page.
3. Identical files were not labelled as identical.
4. The selected commit was hidden behind the row highlight in the graph.
5. A refused redirect gave a cryptic message.
6. Some dropdowns had unclear names for screen readers, some buttons had none, and one label had low contrast in the light theme.
7. The phone layout of the Time Machine and commit list was cramped.
8. Stopping the container killed the server instead of letting it finish, because a helper process was not allowed to signal it.

## Remaining limitations

- No 3D history view and no Tauri desktop version. Both were optional. The replay video uses the browser's recorder instead of Remotion.
- Very large repositories, such as the Linux kernel, were not tested.
- Line origins cannot be cancelled while they run.
- Automatic updates while a repository changes are limited to a notice; you choose when to refresh.
- See [GIT_SUPPORT.md](GIT_SUPPORT.md) for formats that are not supported.
