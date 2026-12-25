# Known limitations

## Not verified

- **The screens behind the tunnel's password.** The gateway asks for a password and forwards to the same container. No version since 2.0 was opened through the tunnel.
- **Docker Desktop on Windows.** The container was built and tested on Linux. Versions 2.0.0 and 2.1.0 were seen running for the owner, 2.2.0 not yet.
- **Browsers other than Chromium**, real phones and tablets, and screen readers. Touch and sizes were emulated, and accessibility was checked with axe rules only, which does not prove full WCAG conformance.
- **Private repositories on GitHub, GitLab or Bitbucket.** Private cloning was tested against a local HTTPS Git server.
- Power failure, a full disk and a damaged database.

## Access

- There is no login. The gateway in front of the tunnel uses one shared account. Everyone who gets in sees every repository, note and log, and can use whatever writing is switched on. The tunnel's operator carries the traffic.

## 3D graph

- It was tested with software rendering, because the test machine has no graphics card. Speed on real graphics hardware was not measured.
- A line follows first parents. Git does not record on which branch a commit was made, so a line is a reading of the graph, not a record.
- Folding a branch that took in work from the main line gives connections in both directions between the two. That is what the parent links say.
- Links and names are read best up to some hundred nodes. Long histories open in periods for that reason.
- Views saved in 2.1.0 open in the timeline layout they were made in. Links without a camera open in orbit.
- Filters, tabs and Back remember per browser tab. Recent comparisons and selections are kept in the browser, not on the server.

## Git

- Missing or damaged objects leave gaps. Commits whose files cannot be read are listed without changes, and Health counts them.
- A shallow clone starts at its first commit. Older history is unknown, not empty.
- Renames are recognised by similar content, as in Git. A file that is moved and rewritten in one commit appears as deleted and added.
- Names of deleted branches come from merge messages. If a message has none, none is shown.
- A branch that was fast-forwarded leaves no trace of where it began.
- Submodules are shown as links and never fetched.

## Sizes

- Theater, Storyboard and Journey need a main line of at most 20,000 commits and 60,000 files.
- Archaeology draws the latest 1,500 changes. Since then lists up to 3,000 files and the newest 500 commits. Totals are always complete.
- Architecture shows folders instead of files above 420 files in its picture of links. The picture of files shows them all.
- The calendar of the constellation gathers commits of the same hour in swarms. If more than a fifth of all commits would be pushed far from their place, the view opens in commit order.
- Source files above 400 KB, more than 6,000 source files and `node_modules` and `vendor` folders are skipped, and the number is shown.
- Treemaps name the 1,500 most changed files. The rest is counted per folder and drawn as one tile each.
- The free layout of the 3D graph works up to 900 nodes. The file overlap of chosen commits covers the first 300.

## Journey video

- Rendering needs a browser with WebCodecs and the tab must stay open. MP4 appears only if the browser can encode H.264.
- The film has no sound.
- After each render, Remotion's library tries to report the render to its maker. The content security policy blocks the request, so nothing leaves the browser. The console shows two red lines about it. The library was not modified.

## Recovery

- A program that writes to the same file at the same instant can still collide with a restore into working files. The default mount is read-only, which rules this out.
- Recovering several files can succeed for some and fail for others. Each file has its own line in the log.
