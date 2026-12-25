# Testing

No test uses mocked answers. Test repositories are built with the `git` command, and results are compared with what `git` says. They are development fixtures, named `fixture-...`.

| Suite | Command | Needs |
|---|---|---|
| Server | `cd backend && cargo test --release` | Rust, git, python3 |
| Interface units | `cd frontend && npm ci && npm test` | Node 22 |
| Whole application in Docker | `sh e2e/run.sh` | Docker, git, python3, Node 22 |
| Private clone and hostile redirect | `python3 e2e/private_clone.py backend/target/release/gittimemachine` | the built server, openssl |

`e2e/run.sh` builds the image, starts it with a read-only mount and runs every browser test, repeats them with a writable mount, restarts the container to check that data survives, and fails on any error in the server log. Stop your own copy first, or set `GTM_PORT`.

The browser tests of the 3D graph draw with software WebGL, so no graphics card is needed.

Two more scripts work against any running copy: `node e2e/viewports.mjs` opens every view at seven sizes, and `node e2e/capture.mjs <folder> [repository]` takes pictures in both themes.

On Windows, run the shell scripts in WSL or Git Bash.

## Development

```sh
cd backend && GTM_REPOS_DIR=~/projects GTM_DATA_DIR=/tmp/gtm GTM_RECOVERED_DIR=/tmp/gtm-out \
  GTM_WEB_DIR=../frontend/dist GTM_SAMPLE_BUNDLE=../sample/orrery-sample.bundle cargo run
cd frontend && npm run dev
```
