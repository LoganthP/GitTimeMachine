# The online version on Vercel

`vercel.json` deploys this repository as one Vercel project with two services.

| Service | From | Public address | What it is |
|---|---|---|---|
| `frontend` | `frontend/` | everything else, `/(.*)` | The landing page and the app, as static files |
| `backend` | `backend/Dockerfile.vercel` | `/api/(.*)` | The Rust server, as a container |

There are no bindings. The browser calls `/api` itself, and neither service calls the other.

## How it keeps your repositories

Vercel starts and stops copies of the backend as it likes, and each has a disk of its own that is wiped. So nothing is entrusted to the server:

| What | Where it is kept |
|---|---|
| The list of your repositories | A cookie in your browser |
| Files you upload | Your browser (IndexedDB). Of a ZIP, only its `.git` part or its bundle is sent and kept |
| Notes, saved places, investigations, storyboards, capsules | Your browser (local storage) |

When a copy of the server is asked for a repository it does not have, it clones it again first, or your browser sends the file again. That can take a few seconds. Clearing the site's data in the browser clears the list. Another browser or computer starts with an empty list.

There is no login. Every visitor has a list of their own and cannot open what is on someone else's.

## Limits

| | Online | On your own computer |
|---|---|---|
| Clone | Public repositories, up to 120 MB | Private ones too, up to `GTM_MAX_CLONE_MB` |
| Upload | Up to 60 MB of history | Up to `GTM_MAX_UPLOAD_MB` |
| Repositories in the list | 10 | No limit |
| Recovered files | Download | Download, or write to a folder |
| Mounted folder, merging identities, clearing the storage | No | Yes |

Tokens are refused online on purpose. Never enter one on a public website.

The limits are set in `backend/Dockerfile.vercel`. A copy has about 500 MB of disk, so do not raise them much.

To show some repositories to everyone, add their addresses to `backend/demo/repositories.txt`. They are cloned while the image is built.

`GTM_READ_ONLY=true` instead of `GTM_ONLINE=true` gives a demo in which nothing can be added.

Your own computer still uses `docker compose`. None of this changes it.

## Try it before deploying

`vercel dev --local` runs both services. It needs Docker. There, `/` shows the list of repositories, because the pages come from the development server.
