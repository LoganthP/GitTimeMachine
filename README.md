# GitTimeMachine

**Travel through the evolution of code.** GitTimeMachine opens a Git repository, replays its history commit by commit, compares any two versions, finds deleted files and brings them back safely. It runs on your computer in Docker. There is no account, no telemetry and no cloud service.

![Theater](docs/images/theater.jpg)

## Start

You need Docker Desktop, or Docker Engine with the Compose plugin.

```sh
docker compose up --build -d
```

Open **http://localhost:8083**. The start page tells what the app does. **Open the app** leads to your repositories, where you can choose **Take the tour** or import your own.

The first build compiles the server and takes several minutes. Later starts take seconds.

| To do this | Run |
|---|---|
| Stop | `docker compose down` |
| Start again | `docker compose up -d` |
| See the log | `docker compose logs -f` |
| Update after changing the code | `docker compose up --build -d` |
| Delete the index, clones and recovery log too | `docker compose down -v` |

## Use your own repositories

1. Copy `.env.example` to `.env`.
2. Set `GTM_REPOS_DIR` to the folder that holds your repositories. On Windows, write it with forward slashes: `GTM_REPOS_DIR=C:/Users/you/projects`
3. Run `docker compose up -d`.
4. On the start page, choose **Import** next to a repository.

The folder is mounted **read-only**, so the container cannot change your work. You can also clone an HTTPS address or import a Git bundle from the start page.

### Import history from a ZIP

GitTimeMachine inspects ZIP files without unpacking them. If you see **“This ZIP is a source snapshot”**, open the archive and check inside the project folder. A ZIP can contain a Git bundle even when it has no `.git` folder.

- **Found a `.bundle` file?** Extract it from the ZIP. On the [start page](http://localhost:8083/), select **Choose a bundle or ZIP**, pick the extracted `.bundle` file and wait for indexing to finish.
- **Found a `.git` folder?** Extract the whole project, including the hidden `.git` folder, into the folder configured by `GTM_REPOS_DIR`. Choose **Rescan**, then **Import** next to the project.
- **Found only source files?** Look for the original repository URL in the project's README, `package.json` or `Cargo.toml`. Confirm it points to the right project, then paste the HTTPS URL into **Clone from a server** and choose **Clone**.

#### Create a bundle from the original repository

If you prefer a portable file, replace the example URL below with the original repository's HTTPS URL. Run these commands in a terminal with Git installed.

```sh
git clone --bare https://github.com/OWNER/REPOSITORY.git project.git
git -C project.git bundle create ../project-history.bundle --all
git -C project.git bundle verify ../project-history.bundle
```

When verification succeeds, upload `project-history.bundle` using **Choose a bundle or ZIP**. The file is next to the `project.git` folder. If you already have a complete local clone, run the following commands inside it instead.

```sh
git bundle create ../project-history.bundle --all
git bundle verify ../project-history.bundle
```

Verification checks the bundle's integrity. The repository may have changed since the ZIP was created. Without a bundle, a `.git` folder or access to the original repository, source files alone cannot recover earlier commits or deleted files.

## What it does

A strip with the whole history runs under the views. The moment you pick there stays with you as you move between them.

| Area | Views |
|---|---|
| Observe | **Overview**: the project at a glance. **Chronoscope**: every commit under a lens, with the files as they stood. **Theater**: watch the project grow file by file. |
| Explore | **Graph** with real parent links. **3D Observatory**: the same graph in space, with groups, replay and an inspector. **Constellation**: the history as a star map. **Branches**: where they left and joined. **Commits**: search and filter. |
| Investigate | **Files** at any commit, with line origins. **Archaeology**: the life of one file or folder. **Impact** of a commit. **Compare** two versions. **Since then**: what happened in between. |
| Measure | **Evolution**: treemap, rhythm, people, hotspots. **Architecture**: folders and imports, compared over time. **Health**: signals with their evidence. |
| Recover | Find deleted files, preview, dry run, confirm, write, verify, log. |
| Tell | **Time capsules**, **Storyboard**, **Journey video** as MP4 or WebM, **Reports** as CSV, JSON, HTML, Markdown and patches. |

The notebook (**B**) keeps places and investigations. [More about each module](docs/ADVANCED_FEATURES.md).

Press **Ctrl K** anywhere to find repositories, commits, branches, files, deleted files and saved work, and to run commands.

## Documentation

- [Online demo on Vercel](docs/VERCEL.md)
- [Configuration](docs/CONFIGURATION.md), [Troubleshooting](docs/TROUBLESHOOTING.md)
- [Advanced features](docs/ADVANCED_FEATURES.md), [Known limitations](docs/KNOWN_LIMITATIONS.md)
- [Recovery safety](docs/RECOVERY.md), [Security](docs/SECURITY.md), [Git support](docs/GIT_SUPPORT.md)
- [Architecture](docs/ARCHITECTURE.md), [HTTP API](docs/API.md), [Design system](docs/DESIGN_SYSTEM.md)
- [3D graph](docs/GRAPH_3D_IMPLEMENTATION.md), [Architecture view](docs/ARCHITECTURE_VIEW_IMPLEMENTATION.md), [Interface refinement](docs/UI_REFINEMENT_REPORT.md)
- [Precision audit](docs/PRECISION_AUDIT_REPORT.md), [Graph tests](docs/GRAPH_INTERACTION_TEST_REPORT.md), [Regression report](docs/REGRESSION_REPORT.md), [Live audit](docs/LIVE_AUDIT_REPORT.md), [Roadmap](docs/REFURBISHMENT_ROADMAP.md), [Interaction inventory](docs/INTERACTION_INVENTORY.md), [Testing](docs/TESTING.md), [Test report](docs/TEST_REPORT.md)

## Sample data

`sample/orrery-sample.bundle` is an invented project. Its people and history are made up so there is something to explore; its Git objects are real and `sample/make_sample.py` rebuilds them. The interface marks it as sample data.

## Licences of note

Journey video uses [Remotion](https://remotion.dev/license), which is free for individuals and small companies only.
