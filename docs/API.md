# HTTP API

Base address: `http://localhost:8083/api`. Answers are JSON. Requests that change something need the header `X-GTM-Request: 1`.

Errors look like this, with a matching HTTP status:

```json
{"error": {"code": "not_found", "message": "What went wrong.", "hint": "What to do next."}}
```

`{id}` is a repository id from `GET /repos`. A `commit`, `from`, `to` or `ref` value can be a hash, a branch, a tag or a form such as `HEAD~3`.

## Repositories and tasks

| Request | Does |
|---|---|
| `GET /health` | Health check |
| `GET /config` | Limits and switches |
| `GET /discover` | Repositories in the mounted folder, each with a `key` |
| `GET /repos` | Imported repositories |
| `POST /repos` `{key}` | Import one from the mounted folder |
| `POST /repos/clone` `{url, username?, token?}` | Clone over HTTPS |
| `POST /repos/upload?name=` | Import a Git bundle sent as the request body |
| `POST /repos/sample` | Import the sample |
| `POST /repos/{id}/refresh` `{fetch?, username?, token?}` | Read new commits; with `fetch`, get them from the server first |
| `DELETE /repos/{id}` | Forget the repository. Files stay. |
| `GET /jobs/{job}`, `POST /jobs/{job}/cancel` | Progress, cancel |

## History

| Request | Returns |
|---|---|
| `GET /repos/{id}/overview` | All overview figures |
| `GET /repos/{id}/refs` | Branches, tags, HEAD, and whether the index is out of date |
| `GET /repos/{id}/commits` | Commits, newest first. Filters: `q`, `author`, `hash`, `from`, `to` (Unix seconds), `ref`, `type`, `path`, `person` (key from `/identities`); paging: `offset`, `limit` |
| `GET /repos/{id}/commits/{rev}?parent=0` | One commit with its changes against a parent |
| `GET /repos/{id}/timeline?ref=&mainline=` | Columns for the timeline, oldest first |
| `GET /repos/{id}/state?commit=` | Every file at a commit, with first and last change, and files deleted by then |
| `GET /repos/{id}/graph?offset=&limit=` | Rows, lanes and parent lines |
| `GET /repos/{id}/graph/matches` | Rows that match commit filters |
| `GET /repos/{id}/scene` | The whole graph in columns for the 3D view: commits, parents, lines, replay order, steps of equal time |
| `POST /repos/{id}/group` | `{commits}`, 1 to 300 hashes: shared ancestors, branches, files with the commits that touch them, people. Reads only. |
| `GET /repos/{id}/graph/relatives?commit=&mode=` | `ancestors`, `descendants` or `branch` |

## Files

| Request | Returns |
|---|---|
| `GET /repos/{id}/tree?commit=&path=` | One folder |
| `GET /repos/{id}/file?commit=&path=` | Content and metadata |
| `GET /repos/{id}/raw?commit=&path=` | The exact bytes, as a download |
| `GET /repos/{id}/history?commit=&path=` | Changes to a file, renames followed |
| `GET /repos/{id}/blame?commit=&path=` | Origin of each line |
| `GET /repos/{id}/deleted?q=&scope=&offset=&limit=` | Deleted files; `scope` is `all` or `head` |
| `GET /repos/{id}/compare?from=&to=` | Changed files. Use `WORKTREE` for the working files |
| `GET /repos/{id}/compare/file?from=&to=&old=&new=` | Lines of one file |
| `GET /repos/{id}/search?q=` | Commits, people, files, deleted files, refs. From three letters on, paths also match with letters left out, after the exact ones. |

## Recovery

`POST /repos/{id}/recovery/plan` is the dry run:

```json
{"items": [{"commit": "1a2b3c4d", "path": "src/old.rs"}], "kind": "export", "on_conflict": "rename"}
```

`kind` is `export`, `directory` (with `folder`) or `worktree`. `on_conflict` is `rename`, `skip` or `overwrite`. Then:

`POST /recovery/execute` `{"plan": "<id>", "confirm": true, "phrase": "<repository name, when asked for>"}`

`GET /recovery/log?repo={id}` lists every attempt.

## Reports

`GET /repos/{id}/export/{file}`, where `{file}` is `commits.csv`, `commits.json`, `commits.md` (all with commit filters), `branches.csv`, `branches.md`, `activity.json`, `activity.md`, `recovery.csv`, `recovery.json`, `recovery.md`, `diff.patch` or `diff.md` (both with `a` and `b`).

`report.html` is the whole report on one page, without scripts.

## Investigation

Every answer comes from the index or directly from Git objects. Days are the author's own calendar days.

| Request | Returns |
|---|---|
| `GET /repos/{id}/card` | Short facts for the library |
| `GET /repos/{id}/lives?ref=` | Exact file changes along the first-parent line. Replaying them gives the tree of every commit on it |
| `GET /repos/{id}/branches` | Main line, branches with merge base and distance, past merges |
| `GET /repos/{id}/lens?commit=&path=` | Changes, people, earlier names, members and connections of a file or folder |
| `GET /repos/{id}/impact?commit=` | Changes, importing files with line numbers, files often changed together with evidence |
| `GET /repos/{id}/architecture?commit=&base=` | Files, import links (`same`, `added`, `removed`), co-change, outside packages |
| `GET /repos/{id}/since?from=&to=` or `?from_day=&to_day=&ref=` | What lies between two versions or days |
| `GET /repos/{id}/analytics?ref=&since=&until=&person=&path=&without=` | Totals, days, weekday and hour, people, the 1,500 most changed files, and `rest`: the other files counted per folder |
| `GET /repos/{id}/health` | Signals and checks |
| `GET /pair?a=&b=` | Two repositories compared |

An import link has `stated: false` when its target was guessed from an alias.

## Notes and settings

| Request | Does |
|---|---|
| `GET`, `POST /repos/{id}/capsules`, `DELETE .../capsules/{key}` | Time capsules: `{id?, rev, name, notes, tags, description}` |
| `GET`, `POST /repos/{id}/saved`, `DELETE .../saved/{key}` | Saved places, investigations and storyboards: `{id?, kind, name, data}` |
| `GET`, `POST /repos/{id}/identities` | Names and addresses, suggestions; `[{name, keys}]` replaces the joined identities |
| `POST /repos/{id}/reindex` | Read the repository again from its first commit. Notes stay |
| `GET /storage`, `POST /storage/clear` | Space in use; free memory and compact the database |

None of these writes to a Git repository.
