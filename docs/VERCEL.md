# An online demo on Vercel

`vercel.json` deploys this repository as one Vercel project with two services.

| Service | From | Public address | What it is |
|---|---|---|---|
| `frontend` | `frontend/` | everything else, `/(.*)` | The landing page and the app, as static files |
| `backend` | `backend/Dockerfile.vercel` | `/api/(.*)` | The Rust server, as a container |

There are no bindings. The browser calls `/api` itself, and neither service calls the other.

## It is a demo, not your own copy

Vercel starts and stops copies of the backend as it likes, and each has a disk of its own that is wiped. The app keeps its database and clones on disk. So online it runs with `GTM_READ_ONLY=true`:

- The sample project is indexed while the image is built, so all copies show the same.
- Everything can be looked at. Cloning, importing, saving notes, restoring files and removing are refused with a message.
- There is no login. Whoever has the address can look.

To show public repositories of yours too, add their addresses to `backend/demo/repositories.txt`. An address that cannot be reached is left out and does not stop the build. The answer to one request may be at most 4.5 MB on Vercel, so choose small ones.

Your own computer still uses `docker compose`. None of this changes it.

## Try it before deploying

`vercel dev --local` runs both services. It needs Docker. There, `/` shows the list of repositories, because the pages come from the development server.
