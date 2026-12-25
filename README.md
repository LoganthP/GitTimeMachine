<div align="center">

<img src="assets/banner.svg" alt="GitTimeMachine. Travel through the evolution of code." width="100%"/>

<a href="https://gittimemachine.vercel.app">
  <img src="https://readme-typing-svg.demolab.com?font=Fira+Code&weight=600&size=21&pause=1000&color=3FD0E6&center=true&vCenter=true&width=820&lines=Replay+a+repository+commit+by+commit.;Fly+through+its+commit+graph+in+3D.;Compare+any+two+versions.;Find+deleted+files+and+bring+them+back.;One+command%3A+docker+compose+up+--build+-d" alt="Replay a repository, fly through its graph in 3D, compare versions, recover deleted files"/>
</a>

<br/>

<img src="https://img.shields.io/badge/Rust-1.85+-B7410E?style=for-the-badge&logo=rust&logoColor=white" alt="Rust 1.85+"/>
<img src="https://img.shields.io/badge/Axum-0.8-5B4B8A?style=for-the-badge&logo=rust&logoColor=white" alt="Axum 0.8"/>
<img src="https://img.shields.io/badge/Tokio-1-1B2025?style=for-the-badge&logo=rust&logoColor=white" alt="Tokio 1"/>
<img src="https://img.shields.io/badge/libgit2-git2_0.20-F05032?style=for-the-badge&logo=git&logoColor=white" alt="libgit2 through git2 0.20"/>
<img src="https://img.shields.io/badge/SQLite-bundled-003B57?style=for-the-badge&logo=sqlite&logoColor=white" alt="SQLite"/>
<br/>
<img src="https://img.shields.io/badge/React-19-20232A?style=for-the-badge&logo=react&logoColor=61DAFB" alt="React 19"/>
<img src="https://img.shields.io/badge/TypeScript-7-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript 7"/>
<img src="https://img.shields.io/badge/Vite-8-646CFF?style=for-the-badge&logo=vite&logoColor=white" alt="Vite 8"/>
<img src="https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white" alt="Tailwind CSS 4"/>
<img src="https://img.shields.io/badge/TanStack_Query-5-FF4154?style=for-the-badge&logo=reactquery&logoColor=white" alt="TanStack Query 5"/>
<br/>
<img src="https://img.shields.io/badge/Three.js-0.188-000000?style=for-the-badge&logo=threedotjs&logoColor=white" alt="Three.js 0.188"/>
<img src="https://img.shields.io/badge/GSAP-3-0AE448?style=for-the-badge&logo=greensock&logoColor=black" alt="GSAP 3"/>
<img src="https://img.shields.io/badge/Motion-15-FFF312?style=for-the-badge&logo=framer&logoColor=black" alt="Motion 15"/>
<img src="https://img.shields.io/badge/Remotion-4-0B84F3?style=for-the-badge" alt="Remotion 4"/>
<img src="https://img.shields.io/badge/D3-hierarchy-F9A03C?style=for-the-badge&logo=d3&logoColor=black" alt="D3 hierarchy"/>
<br/>
<img src="https://img.shields.io/badge/Docker_Compose-v2-2496ED?style=for-the-badge&logo=docker&logoColor=white" alt="Docker Compose v2"/>
<img src="https://img.shields.io/badge/Vercel-Services-000000?style=for-the-badge&logo=vercel&logoColor=white" alt="Vercel Services"/>
<img src="https://img.shields.io/badge/Playwright-2EAD33?style=for-the-badge&logo=playwright&logoColor=white" alt="Playwright"/>
<img src="https://img.shields.io/badge/Vitest-5-6E9F18?style=for-the-badge&logo=vitest&logoColor=white" alt="Vitest 5"/>

<br/><br/>

### [🌐 Open the live site](https://gittimemachine.vercel.app)

[**⚡ Quick start**](#-quick-start) &nbsp;·&nbsp;
[**✨ Features**](#-features) &nbsp;·&nbsp;
[**🧱 Architecture**](#-architecture) &nbsp;·&nbsp;
[**🧰 Tech stack**](#-tech-stack) &nbsp;·&nbsp;
[**🔧 Configuration**](#-configuration) &nbsp;·&nbsp;
[**🔌 API**](#-http-api) &nbsp;·&nbsp;
[**🩹 Troubleshooting**](#-troubleshooting) &nbsp;·&nbsp;
[**📚 Docs**](#-documentation)

</div>

<img src="assets/divider.svg" width="100%" alt=""/>

## 🧭 About

<img src="assets/logo.svg" align="right" width="112" alt="GitTimeMachine logo"/>

**GitTimeMachine** opens a Git repository and lets you move through its history as if it were a film. Replay the project commit by commit, fly through its commit graph in 3D, compare any two versions, see what a change touched, and bring deleted files back safely.

Everything on screen is read from real Git objects through libgit2. Nothing is estimated without saying so, and nothing in your repository is changed: no commits, no branches, no index.

There are two ways to use it:

- **On your own computer** with Docker. Your repositories are mounted read-only, private ones included. No account and no telemetry.
- **Online** at [gittimemachine.vercel.app](https://gittimemachine.vercel.app), for public repositories and files you upload. Your list and notes stay in your browser. [How the two differ](#-online-or-on-your-computer).

<br clear="right"/>

<div align="center">
  <img src="docs/images/theater.jpg" alt="Theater: a project growing file by file" width="92%"/>
  <br/><br/>
  <img src="assets/journey.svg" alt="Bring it in, read, index, travel, recover" width="100%"/>
</div>

<img src="assets/divider.svg" width="100%" alt=""/>

## ✨ Features

21 views in six areas. The strip under them holds the whole history, and the moment you pick there stays with you as you move between views.

<table>
<tr>
<td width="33%" valign="top">

### 👀 Observe

**Overview** shows the project at a glance. **Chronoscope** puts every commit under a lens, with the files as they stood. **Theater** plays the project growing file by file.

</td>
<td width="33%" valign="top">

### 🌌 Explore

**Graph** with real parent links. **3D Observatory**, the same graph in space with replay and an inspector. **Constellation**, the history as a star map. **Branches** and **Commits**.

</td>
<td width="33%" valign="top">

### 🔎 Investigate

**Files** at any commit, with the origin of each line. **Archaeology**, the life of one file. **Impact** of a commit. **Compare** two versions. **Since then**, what happened in between.

</td>
</tr>
<tr>
<td valign="top">

### 📈 Measure

**Evolution**: treemap, rhythm, people and hotspots. **Architecture**: folders and imports, compared over time. **Health**: signals, each with its evidence.

</td>
<td valign="top">

### 🩹 Recover

Find a deleted file on any branch or tag, preview it, do a dry run, write it, and have it checked against Git's own hash.

</td>
<td valign="top">

### 🎬 Tell

**Time capsules** and **Storyboard** keep moments. **Journey video** renders the history as MP4 or WebM. **Reports** as CSV, JSON, HTML, Markdown and patches.

</td>
</tr>
</table>

Also: compare two repositories, a notebook for places and investigations, and a command palette that finds commits, branches, files, deleted files and saved work.

### 📸 Screenshots

<table>
<tr>
<td width="50%"><img src="docs/images/observatory.jpg" alt="3D Observatory"/><p align="center"><b>3D Observatory</b></p></td>
<td width="50%"><img src="docs/images/constellation.jpg" alt="Constellation"/><p align="center"><b>Constellation</b></p></td>
</tr>
<tr>
<td><img src="docs/images/architecture.jpg" alt="Architecture"/><p align="center"><b>Architecture</b></p></td>
<td><img src="docs/screens/dark-time.jpg" alt="Chronoscope"/><p align="center"><b>Chronoscope</b></p></td>
</tr>
</table>

<details>
<summary><b>More screenshots</b></summary>

<br/>

| Overview | Graph |
| :---: | :---: |
| <img src="docs/screens/dark-overview.jpg" alt="Overview"/> | <img src="docs/screens/dark-graph.jpg" alt="Graph"/> |
| **Evolution** | **Impact** |
| <img src="docs/screens/dark-analytics.jpg" alt="Evolution"/> | <img src="docs/screens/dark-impact.jpg" alt="Impact"/> |
| **Compare** | **Recovery** |
| <img src="docs/screens/dark-compare.jpg" alt="Compare"/> | <img src="docs/screens/dark-recovery.jpg" alt="Recovery"/> |
| **Overview, light theme** | **3D Observatory, light theme** |
| <img src="docs/screens/light-overview.jpg" alt="Overview in the light theme"/> | <img src="docs/screens/light-observatory.jpg" alt="3D Observatory in the light theme"/> |

</details>

<img src="assets/divider.svg" width="100%" alt=""/>

## ⚡ Quick start

You need **Docker Desktop**, or Docker Engine with the Compose plugin, and **Git**. Rust and Node.js are not needed: everything is built inside Docker.

### 1. Get the code

```sh
git clone https://github.com/LoganthP/GitTimeMachine.git
cd GitTimeMachine
```

### 2. Build and start

```sh
docker compose up --build -d
```

The first build compiles the server and takes several minutes. Later starts take seconds.

### 3. Open it

Go to **http://localhost:8083**, choose **Open the app**, then **Take the tour** to look around with the sample project.

### 4. Point it at your own repositories

Copy the settings file:

<table>
<tr><th>Windows PowerShell</th><th>Linux / macOS</th></tr>
<tr>
<td>

```powershell
Copy-Item .env.example .env
```

</td>
<td>

```sh
cp .env.example .env
```

</td>
</tr>
</table>

In `.env`, set the folder that holds your repositories. On Windows, write it with forward slashes:

```ini
GTM_REPOS_DIR=C:/Users/you/projects
```

Apply it with `docker compose up -d`, then choose **Import** next to a repository. The folder is mounted read-only and searched four levels deep.

### Everyday commands

| To do this | Run |
| --- | --- |
| Stop | `docker compose down` |
| Start again | `docker compose up -d` |
| See the log | `docker compose logs -f` |
| Check its health | `curl http://localhost:8083/api/health` |
| Update to the newest version | `git pull`, then `docker compose up --build -d` |
| Delete the index, clones, notes and recovery log | `docker compose down -v` |

> [!WARNING]
> `docker compose down -v` cannot be undone. Your own repositories and recovered files stay, because they are in folders of yours.

<img src="assets/divider.svg" width="100%" alt=""/>

## 📥 Ways to bring a repository in

| From | How | Good to know |
| --- | --- | --- |
| **Your folder** | **Import** on the Repositories page | Only on your own computer |
| **A Git server** | Paste the `https://` address and choose **Clone** | Submodules are not fetched |
| **A Git bundle** | **Choose a bundle or ZIP** | Carries the full history in one file |
| **A ZIP** | **Choose a bundle or ZIP** | Needs the hidden `.git` folder or a `.bundle` file inside |

<details>
<summary><b>“This ZIP is a source snapshot”</b></summary>

<br/>

The ZIP holds neither a `.git` folder nor a bundle, so there is no history in it. The ZIP that GitHub offers for download is always like this. Clone the project's address instead.

</details>

<details>
<summary><b>Make a bundle</b></summary>

<br/>

Inside a complete local clone:

```sh
git bundle create ../project-history.bundle --all
git bundle verify ../project-history.bundle
```

From a server, without a local clone:

```sh
git clone --bare https://github.com/OWNER/REPOSITORY.git project.git
git -C project.git bundle create ../project-history.bundle --all
```

</details>

<img src="assets/divider.svg" width="100%" alt=""/>

## 🧱 Architecture

One container on your computer: a Rust server that reads Git, and the React app it serves.

```mermaid
flowchart TB
    B(["Browser at localhost:8083"])

    subgraph C["Docker container, not root, read-only file system"]
        direction TB
        W["React app<br/>21 views, Three.js, Canvas, Remotion"]
        A["Axum API<br/>host check, CSRF check, rate limit"]
        subgraph R["Reading"]
            G["gitops<br/>trees, blobs, diffs, blame"]
            X["index and insight<br/>graph, lanes, ancestry, analytics"]
        end
        subgraph I["Bringing in"]
            N["ingest<br/>clone, fetch, bundle, ZIP"]
            J["indexer<br/>background, cancellable, resumable"]
        end
        K["recovery<br/>plan, write, verify, log"]
    end

    M[["Your repositories<br/>mounted read-only"]]
    D[("SQLite index<br/>and clones")]
    O[["recovered folder"]]
    S{{"Git servers over HTTPS"}}

    B --> W --> A
    A --> G & X & N & K
    N --> J --> D
    X --> D
    G --> M & D
    J --> M
    K --> O
    N -. "checked by netguard" .-> S

    classDef ui fill:#dff6fa,stroke:#1593a8,color:#0b2a31
    classDef core fill:#e8e9ff,stroke:#5a62d6,color:#1b1e4b
    classDef store fill:#1b2025,stroke:#3fd0e6,color:#eef6f8
    classDef out fill:#fdf0d5,stroke:#c98a1b,color:#3a2804
    class B,W ui
    class A,G,X,N,J,K core
    class D,M,O store
    class S out
```

### From a repository to a picture

```mermaid
flowchart LR
    A["Repository"] --> B["Collect tips<br/>branches, remotes, tags, HEAD"]
    B --> C["Pass 1<br/>commit metadata"]
    C --> D["Pass 2<br/>changed files, on several threads"]
    D --> E[("SQLite")]
    E --> F["Compact graph in memory<br/>parents always before children"]
    F --> G["Views and reports"]
    A -. "contents, diffs, blame<br/>read directly from Git" .-> G

    classDef a fill:#dff6fa,stroke:#1593a8,color:#0b2a31
    classDef s fill:#1b2025,stroke:#3fd0e6,color:#eef6f8
    class A,B,C,D,F,G a
    class E s
```

A refresh reads only new commits.

### Bringing a deleted file back

```mermaid
sequenceDiagram
    autonumber
    actor You
    participant App
    participant Server
    participant Git as Git objects
    participant Disk as recovered folder

    You->>App: Pick a deleted file
    App->>Server: Ask for a plan
    Server->>Git: Read the last version before the deletion
    Server-->>App: Dry run with target, size, SHA-256 and conflicts
    Note over App,Server: Nothing has been written yet
    You->>App: Confirm
    App->>Server: Carry out the plan
    Server->>Disk: Write to a temporary file, then move it into place
    Server->>Disk: Read it back and compare both hashes
    Server-->>App: Result for each file, kept in the log
```

### How the online version remembers you

Vercel starts and stops copies of the server and wipes their disks. So your browser keeps the list, and a copy that lacks a repository gets it again by itself.

```mermaid
sequenceDiagram
    autonumber
    participant You as Your browser
    participant V as A copy of the server

    You->>V: Clone this address
    V-->>You: Ready, with your list in a cookie
    Note over V: The copy is stopped and its disk is wiped
    You->>V: Open the repository
    alt It was cloned
        V->>V: Clone it again
    else It was uploaded
        V-->>You: Send the file again
        You->>V: File from the browser's own storage
    end
    V-->>You: The view you asked for
```

<img src="assets/divider.svg" width="100%" alt=""/>

## 🧰 Tech stack

| Layer | Technology | What it does here |
| --- | --- | --- |
| **Server** | Rust, Axum 0.8, Tokio | HTTP API, background jobs, serves the app |
| **Git** | libgit2 through `git2` 0.20 | Reads commits, trees, diffs and blame. No `git` command is run |
| **Database** | SQLite through `rusqlite` 0.37 | Index, notes and the recovery log |
| **File safety** | `cap-std`, `rustix`, `sha2` | Writes that cannot leave their folder, checksums |
| **Imports** | `zip`, own bundle reader | Takes only the history out of an archive |
| **App** | React 19, TypeScript 7, Vite 8 | 21 views, address-based navigation |
| **Look** | Tailwind CSS 4, Lucide, Geologica, Commit Mono | Dark and light theme |
| **Data in the app** | TanStack Query 5, TanStack Virtual 3 | Caching, long lists |
| **3D and pictures** | Three.js 0.188, Canvas 2D, SVG, `d3-hierarchy` | Observatory, constellation, rings, treemaps |
| **Movement** | GSAP 3, Motion 15 | Playback and transitions, quiet with reduced motion |
| **Video** | Remotion 4 | Renders MP4 or WebM in the browser |
| **Code** | highlight.js 11 | Syntax colours |
| **Running it** | Docker Compose, or Vercel Services | Local container, online version |
| **Tests** | `cargo test`, Vitest 5, Playwright | Server, units, whole app in a browser |

<img src="assets/divider.svg" width="100%" alt=""/>

## 🌐 Online or on your computer

| | [Online](https://gittimemachine.vercel.app) | On your computer |
| --- | --- | --- |
| Clone | Public repositories, up to 120 MB | Private ones too, up to 2 GB by default |
| Upload | Up to 60 MB of history | Up to 512 MB by default |
| Repositories in your list | 10 | No limit |
| Import from a folder | No | Yes |
| Recovered files | Download | Download, or write to a folder |
| Where notes are kept | Your browser | The Docker volume |

> [!IMPORTANT]
> Never enter an access token on a public website. The online version refuses them. For private repositories, run GitTimeMachine on your own computer.

<details>
<summary><b>Put your own copy on Vercel</b></summary>

<br/>

1. Fork this repository.
2. In Vercel, choose **Add New → Project** and import the fork.
3. Deploy. `vercel.json` describes both services, the app and the server container.

Services and container images are in beta on Vercel. More in [docs/VERCEL.md](docs/VERCEL.md).

</details>

<img src="assets/divider.svg" width="100%" alt=""/>

## 🔧 Configuration

Every setting is optional and lives in `.env`. Run `docker compose up -d` after a change. The full list is in [docs/CONFIGURATION.md](docs/CONFIGURATION.md).

| Setting | Default | Meaning |
| --- | --- | --- |
| `GTM_REPOS_DIR` | `./repos` | Folder that holds your repositories |
| `GTM_REPOS_MODE` | `ro` | `ro` keeps it read-only |
| `GTM_RECOVERED_DIR` | `./recovered` | Where recovered files are written |
| `GTM_PORT` | `8083` | Port on your computer |
| `GTM_LISTEN_ADDRESS` | `127.0.0.1` | Answers on this computer only |
| `GTM_ALLOW_CLONE` | `true` | Allows cloning and fetching |
| `GTM_MAX_CLONE_MB` | `2048` | Largest clone |
| `GTM_MAX_UPLOAD_MB` | `512` | Largest upload |
| `GTM_ALLOW_WORKTREE_RESTORE` | `false` | Allows restoring into working files. Also needs `GTM_REPOS_MODE=rw` |
| `GTM_TRUSTED_GIT_HOSTS` | empty | Git servers on your own network that may be cloned from |

> [!CAUTION]
> There is no login. Whoever can open the page can read every repository in it. Do not publish the port on a network without a password in front of it.

### Keyboard

| Key | Does |
| --- | --- |
| <kbd>Ctrl</kbd> <kbd>K</kbd> or <kbd>/</kbd> | Search and commands |
| <kbd>1</kbd> to <kbd>6</kbd> | Go to an area. Press again for its next view |
| <kbd>Space</kbd> | Play or pause |
| <kbd>←</kbd> <kbd>→</kbd> | Previous or next commit |
| <kbd>Home</kbd> <kbd>End</kbd> | First or latest commit |
| <kbd>N</kbd> <kbd>P</kbd> | Next or previous change |
| <kbd>B</kbd> | Notebook |
| <kbd>?</kbd> | All shortcuts |

<img src="assets/divider.svg" width="100%" alt=""/>

## 🔌 HTTP API

The app uses a JSON API under `/api`. Requests that change something need the header `X-GTM-Request: 1`. Every route is in [docs/API.md](docs/API.md).

| Request | Returns or does |
| --- | --- |
| `GET /api/repos` | Your repositories and their ids |
| `POST /api/repos/clone` | Clones `{"url": "https://…"}` |
| `GET /api/repos/{id}/overview` | Overview figures |
| `GET /api/repos/{id}/commits?q=&author=&path=` | Commits, with filters |
| `GET /api/repos/{id}/compare?from=v1.0&to=HEAD` | Changed files between two versions |
| `GET /api/repos/{id}/blame?commit=&path=` | Where each line came from |
| `GET /api/repos/{id}/deleted` | Deleted files |
| `POST /api/repos/{id}/recovery/plan` | Dry run of a recovery |
| `GET /api/repos/{id}/export/report.html` | The whole report on one page |

```sh
curl -X POST http://localhost:8083/api/repos/clone \
  -H "X-GTM-Request: 1" -H "Content-Type: application/json" \
  -d '{"url": "https://github.com/OWNER/REPOSITORY"}'
```

<img src="assets/divider.svg" width="100%" alt=""/>

## 🔐 Safety

- **Your repository is only read.** The code has no reset, checkout, clean, push or delete. Branches, tags, commits and the index are never written.
- **Nothing inside a repository runs.** Hooks and scripts are ignored, and those inside a ZIP are left out.
- **Recovery is careful.** It shows a dry run first, keeps existing files, and checks every file it writes against its SHA-256 and Git's own hash.
- **Cloning is guarded.** Only HTTPS, and no private or local network addresses unless you list them.
- **Tokens are used once.** They stay in memory and are never stored or logged.
- **The container has little power.** Read-only file system, unprivileged user, almost all capabilities dropped, port open to this computer only.

More in [docs/SECURITY.md](docs/SECURITY.md) and [docs/RECOVERY.md](docs/RECOVERY.md).

<img src="assets/divider.svg" width="100%" alt=""/>

## 🧪 Development

You need Rust 1.85 or newer, Node.js 22, Git and Python 3.

```sh
# The app, built once so the server can serve it
cd frontend && npm ci && npm run build && cd ..

# The server, on http://localhost:8083
cd backend
GTM_REPOS_DIR=~/projects GTM_DATA_DIR=/tmp/gtm GTM_RECOVERED_DIR=/tmp/gtm-out \
GTM_WEB_DIR=../frontend/dist GTM_SAMPLE_BUNDLE=../sample/orrery-sample.bundle cargo run
```

While you work on the app, run `npm run dev` in `frontend/` next to it. On Windows, use WSL or Git Bash.

| Tests | Run |
| --- | --- |
| Server | `cd backend && cargo test --release` |
| App units | `cd frontend && npm test` |
| Everything, in Docker and a real browser | `sh e2e/run.sh` |

The tests build real repositories with `git` and compare the answers with what `git` says. See [docs/TESTING.md](docs/TESTING.md).

### Project structure

```text
GitTimeMachine/
├── assets/                 pictures of this README
├── backend/                Rust server
│   ├── src/                API, indexer, Git reading, recovery, imports
│   ├── tests/              server tests
│   ├── demo/               sample and settings for the online version
│   └── Dockerfile.vercel   server image for Vercel
├── frontend/               React app
│   ├── src/views/          one file for each view
│   ├── src/observatory/    3D graph engine
│   ├── src/welcome/        landing page
│   └── welcome.html
├── docker/                 start script of the container
├── docs/                   documentation and screenshots
├── e2e/                    browser tests
├── sample/                 invented sample project and its generator
├── docker-compose.yml      the app on your computer
├── vercel.json             the app online
└── .env.example            all settings
```

<img src="assets/divider.svg" width="100%" alt=""/>

## 🩹 Troubleshooting

| What you see | What to do |
| --- | --- |
| The page does not open | Run `docker compose ps`, then `docker compose logs` |
| Port 8083 is in use | Set `GTM_PORT=8090` in `.env` and run `docker compose up -d` |
| No repositories are found | Check `GTM_REPOS_DIR`. On Windows use forward slashes, and let Docker Desktop share the drive |
| “This host name is not allowed” | Open `http://localhost:8083`, or add the name to `GTM_ALLOWED_HOSTS` |
| “This repository has changed since it was indexed” | Choose **Refresh history** |
| Cloning fails | Try `git ls-remote <address>`. For a private repository, use an access token, not your password |
| Permission problems on Linux | Set `GTM_UID` and `GTM_GID` to the output of `id -u` and `id -g` |

More in [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md). What has not been tested, and the size limits, are in [docs/KNOWN_LIMITATIONS.md](docs/KNOWN_LIMITATIONS.md).

## 📚 Documentation

| Topic | Read |
| --- | --- |
| **Using it** | [Advanced features](docs/ADVANCED_FEATURES.md), [Configuration](docs/CONFIGURATION.md), [Troubleshooting](docs/TROUBLESHOOTING.md), [Known limitations](docs/KNOWN_LIMITATIONS.md) |
| **Trusting it** | [Security](docs/SECURITY.md), [Recovery safety](docs/RECOVERY.md), [Git support](docs/GIT_SUPPORT.md) |
| **Building on it** | [Architecture](docs/ARCHITECTURE.md), [HTTP API](docs/API.md), [Design system](docs/DESIGN_SYSTEM.md), [3D graph](docs/GRAPH_3D_IMPLEMENTATION.md), [Architecture view](docs/ARCHITECTURE_VIEW_IMPLEMENTATION.md) |
| **Putting it online** | [The online version on Vercel](docs/VERCEL.md) |
| **Evidence** | [Testing](docs/TESTING.md), [Test report](docs/TEST_REPORT.md), [Regression report](docs/REGRESSION_REPORT.md), [Interaction inventory](docs/INTERACTION_INVENTORY.md), [Graph tests](docs/GRAPH_INTERACTION_TEST_REPORT.md), [Precision audit](docs/PRECISION_AUDIT_REPORT.md), [Live audit](docs/LIVE_AUDIT_REPORT.md), [Interface refinement](docs/UI_REFINEMENT_REPORT.md), [Roadmap](docs/REFURBISHMENT_ROADMAP.md) |

## 📝 Good to know

- **Sample data.** `sample/orrery-sample.bundle` is an invented project. Its people and history are made up, its Git objects are real, and the app marks it as sample data.
- **Remotion's licence.** Journey video uses [Remotion](https://remotion.dev/license), which is free for individuals and small companies only.

<div align="center">

<img src="assets/divider.svg" width="100%" alt=""/>

<img src="assets/logo.svg" width="56" alt="GitTimeMachine logo"/>

**GitTimeMachine** · Travel through the evolution of code

<a href="https://gittimemachine.vercel.app"><img src="https://img.shields.io/badge/Live_site-1593A8?style=for-the-badge&logo=vercel&logoColor=white" alt="Live site"/></a>
<a href="https://github.com/LoganthP"><img src="https://img.shields.io/badge/GitHub-LoganthP-181717?style=for-the-badge&logo=github&logoColor=white" alt="GitHub"/></a>
<a href="https://www.linkedin.com/in/loganth-p-158667280/"><img src="https://img.shields.io/badge/LinkedIn-Loganth_P-0A66C2?style=for-the-badge" alt="LinkedIn"/></a>

Made by [Loganth P](https://github.com/LoganthP)

<sub>If GitTimeMachine helped you understand a project, a ⭐ is much appreciated.</sub>

</div>
