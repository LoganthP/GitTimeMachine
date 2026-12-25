# Troubleshooting

**The page does not open.** Run `docker compose ps`. If the container is not healthy, read `docker compose logs`.

**Port 8083 is in use.** Set `GTM_PORT=8090` in `.env`, run `docker compose up -d` and open that port.

**"This host name is not allowed."** Open the page as `http://localhost:8083`, or add the name you use to `GTM_ALLOWED_HOSTS`.

**No repositories are found.** `GTM_REPOS_DIR` must be a folder that contains repositories, at most four levels deep. On Windows, use forward slashes and make sure Docker Desktop may share that drive. Run `docker compose up -d` after a change.

**"This repository refers to Git data outside the mounted folder."** It is a linked worktree or a shared clone. Import its main repository instead.

**Git reports a permission problem on Linux.** Set `GTM_UID` and `GTM_GID` to your own ids.

**"This repository has changed since it was indexed."** Choose Refresh history. Only new commits are read.

**A deleted file is not listed.** Choose "All branches and tags". If its commit is no longer on any branch, see [RECOVERY.md](RECOVERY.md#what-cannot-be-found).

**"Back into the repository" is greyed out.** Set `GTM_ALLOW_WORKTREE_RESTORE=true` and `GTM_REPOS_MODE=rw`, then run `docker compose up -d`.

**Cloning fails.** Test the address with `git ls-remote <address>` on your computer. For a private repository, use an access token instead of your password. For a server on your own network, set `GTM_TRUSTED_GIT_HOSTS`.

**The build fails while downloading.** Check the connection and run the command again; finished steps are kept. Behind a company proxy, set the proxy in Docker's own settings.

**Start over.** `docker compose down -v` deletes the index, the recovery log and repositories cloned or imported here. Your own repositories and recovered files stay.
