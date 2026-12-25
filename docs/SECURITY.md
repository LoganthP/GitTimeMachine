# Security

GitTimeMachine is a single-user tool for your own computer. Repositories are treated as untrusted input.

## Access
- The port is published on 127.0.0.1 only. There is no login.
- Requests are answered only for known host names, which stops DNS rebinding.
- Requests that change something need a custom header, and a foreign `Origin` is refused. Other websites therefore cannot trigger actions.
- Requests are limited in rate and size. A content security policy allows scripts from the application only.

## Repositories
- API callers send ids, never paths. A repository whose metadata points outside the mounted folders (`.git` file, `core.worktree`, alternates) is refused.
- Hooks, configured filters, build scripts and submodule fetches are never run. The image has no Git command line.
- The host's Git configuration is not read.
- libgit2's folder ownership check is switched off, because mounted folders belong to another user. That check exists to stop configured commands from running, and none are run here.

## Cloning
- HTTPS only. `git://`, `ssh://`, `http://` and `file://` are refused.
- Every connection goes through a small internal proxy that resolves the name itself, refuses private, local and reserved addresses, and connects to the address it checked. Redirects and changing DNS answers pass the same check.
- Private-network servers must be listed in `GTM_TRUSTED_GIT_HOSTS`.
- If you set `GTM_UPSTREAM_PROXY` and names cannot be resolved locally, address checks for names are left to that proxy.
- A token is held in memory for one clone or fetch, offered once and only to the host you typed, then dropped. It is never written to the database, the Git configuration or the log. The memory of the browser tab and of the HTTP library is outside that guarantee.

## Container
- Runs as an unprivileged user with a read-only file system, no added privileges, and four capabilities that are used at start and then dropped.
- `/repos` is read-only by default.

## Browser
- The content security policy allows connections to the application only. It also stops the usage report that the Remotion library attempts after rendering a film.
- Notes, capsules and saved places are stored in the application's own database and never sent anywhere.
- If you put a tunnel in front, protect it with a password. Whoever gets in can read every repository.

See [RECOVERY.md](RECOVERY.md) for how files are written.
