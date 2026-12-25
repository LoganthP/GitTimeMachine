//! Runs the real HTTP router against real repositories built with the git command line,
//! and compares the answers with what git itself reports.
use axum::{body::Body, http::Request};
use gtm::{api, config::Config, App, Shared};
use http_body_util::BodyExt;
use serde_json::{json, Value};
use std::{path::{Path, PathBuf}, process::Command, time::Duration};
use tower::ServiceExt;

struct Env { dir: tempfile::TempDir, app: Shared }

fn git(dir: &Path, args: &[&str]) -> String {
    let o = Command::new("git").arg("-C").arg(dir).args(args)
        .envs([("GIT_CONFIG_GLOBAL", "/dev/null"), ("GIT_AUTHOR_NAME", "Test"), ("GIT_AUTHOR_EMAIL", "t@example.org"), ("GIT_COMMITTER_NAME", "Test"), ("GIT_COMMITTER_EMAIL", "t@example.org")])
        .output().unwrap();
    assert!(o.status.success(), "git {args:?}: {}", String::from_utf8_lossy(&o.stderr));
    String::from_utf8_lossy(&o.stdout).trim_end().to_string()
}

fn cfg(d: &Path) -> Config {
    let mut c = Config::from_env();
    c.repos_dir = d.join("repos"); c.data_dir = d.join("data"); c.recovered_dir = d.join("recovered"); c.web_dir = d.join("web");
    c.sample_bundle = Path::new(env!("CARGO_MANIFEST_DIR")).join("../sample/orrery-sample.bundle");
    c.allow_worktree_restore = true; c.trusted_git_hosts = vec![]; c.upstream_proxy = None; c.rate_per_10s = 100_000;
    c
}
fn env_with(f: impl FnOnce(&mut Config)) -> Env {
    // libgit2 settings are per process, so all tests share one config folder that outlives them.
    static SETUP: std::sync::Once = std::sync::Once::new();
    SETUP.call_once(|| gtm::gitops::init_libgit2(&cfg(&tempfile::tempdir().unwrap().keep())));
    let dir = tempfile::tempdir().unwrap();
    std::fs::create_dir_all(dir.path().join("repos")).unwrap();
    let mut c = cfg(dir.path());
    f(&mut c);
    Env { app: App::new(c).unwrap(), dir }
}

impl Env {
    fn repos(&self) -> PathBuf { self.dir.path().join("repos") }
    fn recovered(&self) -> PathBuf { self.dir.path().join("recovered") }
    async fn send(&self, method: &str, uri: &str, body: Vec<u8>, hdr: &[(&str, &str)]) -> (u16, Vec<u8>) {
        let mut r = Request::builder().method(method).uri(uri);
        for (k, v) in hdr { r = r.header(*k, *v); }
        let res = api::router(self.app.clone()).oneshot(r.body(Body::from(body)).unwrap()).await.unwrap();
        (res.status().as_u16(), res.into_body().collect().await.unwrap().to_bytes().to_vec())
    }
    async fn try_get(&self, p: &str) -> (u16, Value) { let (s, b) = self.send("GET", &format!("/api{p}"), vec![], &[("host", "localhost")]).await; (s, serde_json::from_slice(&b).unwrap_or(Value::Null)) }
    async fn get(&self, p: &str) -> Value { let (s, v) = self.try_get(p).await; assert_eq!(s, 200, "{p}: {v}"); v }
    async fn post(&self, p: &str, b: Value) -> (u16, Value) {
        let (s, b) = self.send("POST", &format!("/api{p}"), b.to_string().into_bytes(), &[("host", "localhost"), ("x-gtm-request", "1"), ("content-type", "application/json")]).await;
        (s, serde_json::from_slice(&b).unwrap_or(Value::Null))
    }
    async fn wait(&self, job: &Value) -> Value {
        for _ in 0..1200 {
            let j = self.get(&format!("/jobs/{}", job.as_str().unwrap())).await;
            if j["status"] != "running" { return j; }
            tokio::time::sleep(Duration::from_millis(25)).await;
        }
        panic!("job never finished");
    }
    /// Registers `repos/<name>` through discovery and waits for the index.
    async fn import(&self, name: &str) -> String {
        let f = self.get("/discover").await;
        let key = f.as_array().unwrap().iter().find(|x| x["name"] == name).unwrap_or_else(|| panic!("{name} not in {f}"))["key"].clone();
        let (s, v) = self.post("/repos", json!({"key": key})).await;
        assert_eq!(s, 200, "{v}");
        let j = self.wait(&v["job"]).await;
        assert_eq!(j["status"], "done", "{j}");
        v["repo"]["id"].as_str().unwrap().into()
    }
}

fn sample(at: &Path) -> PathBuf {
    let o = Command::new("python3").arg(Path::new(env!("CARGO_MANIFEST_DIR")).join("../sample/make_sample.py")).arg(at).output().unwrap();
    assert!(o.status.success(), "{}", String::from_utf8_lossy(&o.stderr));
    at.into()
}
async fn with_sample() -> (Env, PathBuf, String) { let e = env_with(|_| {}); let r = sample(&e.repos().join("orrery")); let id = e.import("orrery").await; (e, r, id) }
fn strs(v: &Value) -> Vec<String> { v.as_array().unwrap().iter().map(|x| x.as_str().unwrap().to_string()).collect() }

#[tokio::test]
async fn discovers_and_registers_only_real_repositories() {
    let (e, _, id) = with_sample().await;
    git(e.dir.path(), &["clone", "-q", "--bare", "repos/orrery", "repos/group/mirror.git"]);
    std::fs::create_dir_all(e.repos().join("not-a-repo/src")).unwrap();
    let f = e.get("/discover").await;
    let names: Vec<_> = f.as_array().unwrap().iter().map(|x| x["name"].as_str().unwrap()).collect();
    assert_eq!(names, ["mirror.git", "orrery"]);
    assert_eq!(f[1]["registered"], json!(id));
    let bare = e.import("mirror.git").await;
    assert_eq!(e.get(&format!("/repos/{bare}/refs")).await["bare"], true);
    let (s, _) = e.post("/repos", json!({"key": "/etc"})).await;
    assert_eq!(s, 404);
}

#[tokio::test]
async fn history_matches_git() {
    let (e, r, id) = with_sample().await;
    let t = e.get(&format!("/repos/{id}/timeline")).await;
    let mut ours = strs(&t["oid"]);
    let mut theirs: Vec<String> = git(&r, &["rev-list", "--all"]).lines().map(Into::into).collect();
    let pos: std::collections::HashMap<_, _> = ours.iter().cloned().enumerate().map(|(i, o)| (o, i)).collect();
    for o in &ours {
        let c = e.get(&format!("/repos/{id}/commits/{o}")).await;
        let want = git(&r, &["show", "-s", "--format=%P%n%an%n%ae%n%at%n%cn%n%ct%n%s", o]);
        let want: Vec<&str> = want.split('\n').collect();
        assert_eq!(strs(&c["parents"]).join(" "), want[0]);
        assert_eq!([&c["author"], &c["email"], &c["committer"], &c["summary"]], [&json!(want[1]), &json!(want[2]), &json!(want[4]), &json!(want[6])]);
        assert_eq!([c["time"].to_string(), c["commit_time"].to_string()], [want[3], want[5]]);
        for p in strs(&c["parents"]) { assert!(pos[&p] < pos[o], "a parent must come before its child"); }
        // File statistics against `git show --numstat -M` for ordinary commits.
        if strs(&c["parents"]).len() < 2 {
            let n = git(&r, &["-c", "core.quotepath=off", "show", "--format=", "--numstat", "-M", "--no-ext-diff", o]);
            let (mut a, mut d, mut files) = (0, 0, 0);
            for l in n.lines().filter(|l| !l.is_empty()) { let p: Vec<_> = l.split('\t').collect(); a += p[0].parse().unwrap_or(0); d += p[1].parse().unwrap_or(0); files += 1; }
            assert_eq!([&c["adds"], &c["dels"], &c["files"]], [&json!(a), &json!(d), &json!(files)], "{o}");
        }
    }
    ours.sort(); theirs.sort();
    assert_eq!(ours, theirs);
    let merges = e.get(&format!("/repos/{id}/commits?type=merge")).await;
    assert_eq!(merges["total"].to_string(), git(&r, &["rev-list", "--all", "--merges", "--count"]));
    let on = e.get(&format!("/repos/{id}/commits?ref=rust-core")).await;
    assert_eq!(on["total"].to_string(), git(&r, &["rev-list", "--count", "rust-core"]));
    let ml = e.get(&format!("/repos/{id}/timeline?ref=main&mainline=true")).await;
    assert_eq!(ml["oid"].as_array().unwrap().len().to_string(), git(&r, &["rev-list", "--first-parent", "--count", "main"]));
}

#[tokio::test]
async fn refs_branches_and_containment() {
    let (e, r, id) = with_sample().await;
    let v = e.get(&format!("/repos/{id}/refs")).await;
    let names = |k: &str| { let mut n: Vec<String> = v["refs"].as_array().unwrap().iter().filter(|x| x["kind"] == k).map(|x| x["name"].as_str().unwrap().into()).collect(); n.sort(); n.join("\n") };
    assert_eq!(names("branch"), git(&r, &["for-each-ref", "--format=%(refname:short)", "refs/heads"]));
    assert_eq!(names("tag"), git(&r, &["for-each-ref", "--format=%(refname:short)", "refs/tags"]));
    assert_eq!(v["head_branch"], "main");
    let c = e.get(&format!("/repos/{id}/commits/v0.2.0")).await;
    let mut on: Vec<String> = c["branches"].as_array().unwrap().iter().map(|b| b["name"].as_str().unwrap().into()).collect();
    on.sort();
    assert_eq!(on.join("\n"), git(&r, &["branch", "--contains", "v0.2.0", "--format=%(refname:short)"]));
}

#[tokio::test]
async fn trees_and_files_match_git_objects() {
    let (e, r, id) = with_sample().await;
    for rev in ["v0.1.0", "v0.2.0", "main", "rust-core"] {
        let s = e.get(&format!("/repos/{id}/state?commit={rev}")).await;
        let mut ours: Vec<String> = s["files"].as_array().unwrap().iter().map(|f| format!("{} {}", f[1], f[0].as_str().unwrap())).collect();
        let mut theirs: Vec<String> = git(&r, &["-c", "core.quotepath=off", "ls-tree", "-r", "-l", rev]).lines().map(|l| { let (m, p) = l.split_once('\t').unwrap(); format!("{} {p}", m.split_whitespace().last().unwrap()) }).collect();
        ours.sort(); theirs.sort();
        assert_eq!(ours, theirs, "{rev}");
    }
    let f = e.get(&format!("/repos/{id}/file?commit=v0.1.0&path=orrery/kepler.py")).await;
    assert_eq!(f["oid"], git(&r, &["rev-parse", "v0.1.0:orrery/kepler.py"]));
    assert_eq!(f["text"].as_str().unwrap().trim_end(), git(&r, &["show", "v0.1.0:orrery/kepler.py"]));
    let b = e.get(&format!("/repos/{id}/file?commit=main&path=viewer/assets/icon.png")).await;
    assert_eq!([&b["binary"], &b["image"], &b["text"]], [&json!(true), &json!("image/png"), &Value::Null]);
    let u = e.get(&format!("/repos/{id}/file?commit=main&path=docs/%E8%A6%B3%E6%B8%AC%E3%83%A1%E3%83%A2.md")).await;
    assert!(u["text"].as_str().unwrap().contains("木星"));
    let t = e.get(&format!("/repos/{id}/tree?commit=main&path=orrery")).await;
    for x in t["entries"].as_array().unwrap() {
        assert_eq!(x["last"]["oid"], git(&r, &["log", "-1", "--format=%H", "main", "--", x["path"].as_str().unwrap()]), "{}", x["path"]);
    }
}

#[tokio::test]
async fn renames_are_followed() {
    let (e, r, id) = with_sample().await;
    let h = e.get(&format!("/repos/{id}/history?commit=main&path=orrery/core/kepler.py")).await;
    let ours: Vec<_> = h["versions"].as_array().unwrap().iter().map(|v| v["oid"].as_str().unwrap()).collect::<Vec<_>>();
    assert_eq!(ours.join("\n"), git(&r, &["log", "--follow", "--format=%H", "main", "--", "orrery/core/kepler.py"]));
    assert!(h["versions"].as_array().unwrap().iter().any(|v| v["change"]["status"] == "R" && v["change"]["old_path"] == "orrery/kepler.py"));
}

#[tokio::test]
async fn finds_deleted_files_and_their_last_content() {
    let (e, r, id) = with_sample().await;
    let d = e.get(&format!("/repos/{id}/deleted")).await;
    let mut p: Vec<_> = d["files"].as_array().unwrap().iter().map(|f| f["path"].as_str().unwrap()).collect();
    p.sort();
    assert_eq!(p, ["docs/notes.txt", "orrery/legacy_julian.py", "scripts/plot_orbit.py"], "renamed files are not deletions");
    for f in d["files"].as_array().unwrap() {
        let path = f["path"].as_str().unwrap();
        let del = git(&r, &["log", "--diff-filter=D", "-1", "--format=%H", "main", "--", path]);
        assert_eq!(f["deleted_by"]["oid"], del);
        assert_eq!(f["blob"], git(&r, &["rev-parse", &format!("{del}^:{path}")]));
    }
}

#[tokio::test]
async fn comparisons_match_git() {
    let (e, r, id) = with_sample().await;
    for (a, b) in [("v0.1.0", "v0.3.0"), ("main", "rust-core"), ("v0.3.0", "v0.1.0"), ("main~3", "main")] {
        let c = e.get(&format!("/repos/{id}/compare?from={a}&to={b}")).await;
        let (mut x, mut y) = (0, 0);
        for l in git(&r, &["diff", "--numstat", "-M", a, b]).lines() { let p: Vec<_> = l.split('\t').collect(); x += p[0].parse().unwrap_or(0); y += p[1].parse().unwrap_or(0); }
        assert_eq!([&c["adds"], &c["dels"]], [&json!(x), &json!(y)], "{a}..{b}");
        // Rebuild both files from the returned lines and check them against the blobs.
        for f in c["changes"].as_array().unwrap().iter().filter(|f| f["binary"] == false) {
            let new = f["path"].as_str().unwrap();
            let old = f["old_path"].as_str().unwrap_or(new);
            let q = |s: &str| s.bytes().map(|b| format!("%{b:02X}")).collect::<String>();
            let d = e.get(&format!("/repos/{id}/compare/file?from={a}&to={b}&old={}&new={}", q(old), q(new))).await;
            for (skip, rev, path, gone) in [("+", a, old, "A"), ("-", b, new, "D")] {
                if f["status"] == gone { continue; }
                let t: Vec<_> = d["lines"].as_array().unwrap().iter().filter(|l| l[0] != skip).map(|l| l[3].as_str().unwrap()).collect();
                assert_eq!(t.join("\n").trim_end(), git(&r, &["show", &format!("{rev}:{path}")]), "{path}");
            }
        }
    }
    let (_, patch) = e.send("GET", &format!("/api/repos/{id}/export/diff.patch?a=v0.1.0&b=v0.2.0"), vec![], &[("host", "localhost")]).await;
    let w = e.dir.path().join("apply");
    git(e.dir.path(), &["clone", "-q", "repos/orrery", "apply"]);
    git(&w, &["checkout", "-q", "v0.1.0"]);
    std::fs::write(e.dir.path().join("p.patch"), patch).unwrap();
    git(&w, &["apply", "../p.patch"]);
    git(&w, &["add", "-A"]);
    assert_eq!(git(&w, &["write-tree"]), git(&r, &["rev-parse", "v0.2.0^{tree}"]), "the exported patch must reproduce the tree");
}

#[tokio::test]
async fn working_tree_comparison_sees_uncommitted_changes_and_ignores_crlf() {
    let (e, r, id) = with_sample().await;
    let crlf = std::fs::read_to_string(r.join("LICENSE")).unwrap().replace('\n', "\r\n");
    std::fs::write(r.join("LICENSE"), crlf).unwrap();
    std::fs::write(r.join("README.md"), "changed\n").unwrap();
    std::fs::write(r.join("new file.txt"), "fresh\n").unwrap();
    let c = e.get(&format!("/repos/{id}/compare?from=HEAD&to=WORKTREE")).await;
    let mut p: Vec<_> = c["changes"].as_array().unwrap().iter().map(|f| format!("{}{}", f["status"].as_str().unwrap(), f["path"].as_str().unwrap())).collect();
    p.sort();
    assert_eq!(p, ["Anew file.txt", "MREADME.md"], "{c}");

    let d = e.get(&format!("/repos/{id}/compare/file?from=HEAD&to=WORKTREE&old=README.md&new=README.md")).await;
    assert_eq!(d["adds"], 1);
    let back = e.get(&format!("/repos/{id}/compare?from=WORKTREE&to=v0.1.0")).await;
    assert!(back["files"].as_u64().unwrap() > 5);
}

#[tokio::test]
async fn blame_matches_git() {
    let (e, r, id) = with_sample().await;
    for (rev, path) in [("main", "orrery/core/kepler.py"), ("main", "data/planets.csv"), ("v0.1.0", "orrery/kepler.py"), ("main", "viewer/viewer.js")] {
        let b = e.get(&format!("/repos/{id}/blame?commit={rev}&path={path}")).await;
        let mut ours = vec![];
        for h in b["hunks"].as_array().unwrap() { for _ in 0..h["lines"].as_u64().unwrap() { ours.push(h["commit"].as_str().unwrap().to_string()); } }
        let theirs: Vec<String> = git(&r, &["blame", "-s", "-l", "--root", rev, "--", path]).lines().map(|l| l.split(' ').next().unwrap().trim_start_matches('^').to_string()).collect();
        assert_eq!(ours, theirs, "{path}");
    }
    assert_eq!(e.try_get(&format!("/repos/{id}/blame?commit=main&path=viewer/assets/icon.png")).await.0, 400);
}

#[tokio::test]
async fn graph_edges_are_the_parent_links() {
    let (e, r, id) = with_sample().await;
    let g = e.get(&format!("/repos/{id}/graph?limit=1000")).await;
    let rows = strs(&json!(g["rows"].as_array().unwrap().iter().map(|r| r["oid"].clone()).collect::<Vec<_>>()));
    let mut ours: Vec<String> = g["edges"].as_array().unwrap().iter().map(|x| format!("{} {}", rows[x[0].as_u64().unwrap() as usize], rows[x[2].as_u64().unwrap() as usize])).collect();
    let mut theirs: Vec<String> = git(&r, &["rev-list", "--all", "--parents"]).lines().flat_map(|l| { let mut w = l.split(' '); let c = w.next().unwrap().to_string(); w.map(move |p| format!("{c} {p}")).collect::<Vec<_>>() }).collect();
    ours.sort(); theirs.sort();
    assert_eq!(ours, theirs);
    let a = e.get(&format!("/repos/{id}/graph/relatives?commit=v0.2.0&mode=ancestors")).await;
    assert_eq!(a["rows"].as_array().unwrap().len().to_string(), git(&r, &["rev-list", "--count", "v0.2.0"]));
    let d = e.get(&format!("/repos/{id}/graph/relatives?commit=v0.2.0&mode=descendants")).await;
    let want = git(&r, &["rev-list", "--all", "--ancestry-path", "^v0.2.0"]).lines().count() + 1;
    assert_eq!(d["rows"].as_array().unwrap().len(), want);
    // No two commits in the same lane may be crossed by an unrelated line in that lane.
    let lane: Vec<_> = g["rows"].as_array().unwrap().iter().map(|r| r["lane"].as_u64().unwrap()).collect();
    for x in g["edges"].as_array().unwrap() { for row in x[0].as_u64().unwrap() + 1..x[2].as_u64().unwrap() { assert_ne!(lane[row as usize], x[4].as_u64().unwrap(), "line {x} runs through commit at row {row}"); } }
}

#[tokio::test]
async fn recovery_exports_and_verifies() {
    let (e, r, id) = with_sample().await;
    let status = git(&r, &["status", "--porcelain"]);
    let del = git(&r, &["log", "--diff-filter=D", "-1", "--format=%H", "--", "orrery/legacy_julian.py"]);
    let items = json!([{"commit": format!("{del}^"), "path": "orrery/legacy_julian.py"}, {"commit": "main", "path": "viewer/assets/icon.png"}, {"commit": "main", "path": "docs/観測メモ.md"}]);
    let (s, p) = e.post(&format!("/repos/{id}/recovery/plan"), json!({"items": items, "kind": "export"})).await;
    assert_eq!(s, 200, "{p}");
    assert_eq!(std::fs::read_dir(e.recovered()).unwrap().count(), 0, "a preview writes nothing");
    assert_eq!(e.post("/recovery/execute", json!({"plan": p["id"]})).await.0, 400, "needs confirmation");
    let (s, o) = e.post("/recovery/execute", json!({"plan": p["id"], "confirm": true})).await;
    assert_eq!(s, 200, "{o}");
    for x in o.as_array().unwrap() {
        assert_eq!([&x["outcome"], &x["verified"]], [&json!("recovered"), &json!(true)], "{x}");
        let f = e.recovered().join(x["target"].as_str().unwrap());
        assert_eq!(git(&r, &["hash-object", "--no-filters", f.to_str().unwrap()]), x["blob"].as_str().unwrap());
    }
    assert_eq!(e.post("/recovery/execute", json!({"plan": p["id"], "confirm": true})).await.0, 409, "a preview works once");
    assert_eq!(git(&r, &["status", "--porcelain"]), status, "the source repository is untouched");
    assert_eq!(e.get(&format!("/recovery/log?repo={id}")).await.as_array().unwrap().len(), 3);
}

#[tokio::test]
async fn recovery_never_silently_replaces_a_file() {
    let (e, r, id) = with_sample().await;
    let item = json!([{"commit": "v0.1.0", "path": "README.md"}]);
    std::fs::write(r.join("README.md"), "my unsaved work\n").unwrap();
    let head = git(&r, &["rev-parse", "HEAD"]);
    let index = std::fs::read(r.join(".git/index")).unwrap();
    let plan = |c: &'static str| { let (e, id, item) = (&e, &id, &item); async move { e.post(&format!("/repos/{id}/recovery/plan"), json!({"items": item, "kind": "worktree", "on_conflict": c})).await.1 } };

    let p = plan("rename").await;
    assert_eq!([&p["items"][0]["action"], &p["items"][0]["uncommitted"]], [&json!("rename"), &json!(true)]);
    let (_, o) = e.post("/recovery/execute", json!({"plan": p["id"], "confirm": true, "phrase": "orrery"})).await;
    assert!(o[0]["target"].as_str().unwrap().starts_with("README.recovered-"));
    assert_eq!(std::fs::read_to_string(r.join("README.md")).unwrap(), "my unsaved work\n");

    let p = plan("skip").await;
    let (_, o) = e.post("/recovery/execute", json!({"plan": p["id"], "confirm": true, "phrase": "orrery"})).await;
    assert_eq!(o[0]["outcome"], "skipped");

    // Overwrite: refused without the phrase, refused if the file moved on, backed up otherwise.
    let p = plan("overwrite").await;
    assert_eq!(e.post("/recovery/execute", json!({"plan": p["id"], "confirm": true})).await.0, 400);
    std::fs::write(r.join("README.md"), "even newer work\n").unwrap();
    let (_, o) = e.post("/recovery/execute", json!({"plan": p["id"], "confirm": true, "phrase": "orrery"})).await;
    assert_eq!(o[0]["outcome"], "failed");
    assert_eq!(std::fs::read_to_string(r.join("README.md")).unwrap(), "even newer work\n");
    let p = plan("overwrite").await;
    let (_, o) = e.post("/recovery/execute", json!({"plan": p["id"], "confirm": true, "phrase": "orrery"})).await;
    assert_eq!(o[0]["outcome"], "recovered", "{o}");
    let b = o[0]["backup"].as_str().unwrap().strip_prefix("recovered/").unwrap();
    assert_eq!(std::fs::read_to_string(e.recovered().join(b)).unwrap(), "even newer work\n");
    assert_eq!(git(&r, &["hash-object", "README.md"]), git(&r, &["rev-parse", "v0.1.0:README.md"]));
    assert_eq!(git(&r, &["rev-parse", "HEAD"]), head);
    assert_eq!(std::fs::read(r.join(".git/index")).unwrap(), index, "the Git index is never written");
    assert!(!std::fs::read_dir(&r).unwrap().any(|f| f.unwrap().file_name().to_string_lossy().starts_with(".gtm-")), "no temporary files left");
}

#[tokio::test]
async fn a_file_that_appears_after_the_preview_is_kept() {
    let (e, _, id) = with_sample().await;
    let (_, p) = e.post(&format!("/repos/{id}/recovery/plan"), json!({"items": [{"commit": "main", "path": "LICENSE"}], "kind": "directory", "folder": "mine"})).await;
    std::fs::create_dir_all(e.recovered().join("mine")).unwrap();
    std::fs::write(e.recovered().join("mine/LICENSE"), "someone else's").unwrap();
    let (_, o) = e.post("/recovery/execute", json!({"plan": p["id"], "confirm": true})).await;
    assert_eq!(o[0]["outcome"], "failed");
    assert_eq!(std::fs::read_to_string(e.recovered().join("mine/LICENSE")).unwrap(), "someone else's");
}

#[tokio::test]
async fn unsafe_destinations_are_refused() {
    let (e, r, id) = with_sample().await;
    let url = format!("/repos/{id}/recovery/plan");
    for f in ["../out", "/etc", "a/../../b", "C:/x", "a\\b", ".git/hooks", "a/.GIT /x", "git~1", "", "a//b", "a\u{0}b"] {
        let (s, v) = e.post(&url, json!({"items": [{"commit": "main", "path": "LICENSE"}], "kind": "directory", "folder": f})).await;
        assert_eq!(s, 400, "{f}: {v}");
    }
    for d in ["../x", "/etc/passwd", ".git/hooks/post-checkout", "sub/.git/config"] {
        let (s, v) = e.post(&url, json!({"items": [{"commit": "main", "path": "LICENSE", "dest": d}], "kind": "worktree"})).await;
        assert_eq!((s, &v["items"][0]["action"]), (200, &json!("blocked")), "{d}: {v}");
    }
    // Links inside the destination, including one that points into .git.
    std::os::unix::fs::symlink("/tmp", e.recovered().join("escape")).unwrap();
    std::os::unix::fs::symlink(".git/hooks", r.join("hooks")).unwrap();
    let (_, v) = e.post(&url, json!({"items": [{"commit": "main", "path": "LICENSE"}], "kind": "directory", "folder": "escape"})).await;
    assert_eq!(v["items"][0]["action"], "blocked", "{v}");
    let (_, v) = e.post(&url, json!({"items": [{"commit": "main", "path": "LICENSE", "dest": "hooks/pre-commit"}], "kind": "worktree"})).await;
    assert_eq!(v["items"][0]["action"], "blocked", "{v}");
    // A folder swapped for a link between preview and confirmation.
    let (_, p) = e.post(&url, json!({"items": [{"commit": "main", "path": "LICENSE"}], "kind": "directory", "folder": "later"})).await;
    let out = tempfile::tempdir().unwrap();
    std::os::unix::fs::symlink(out.path(), e.recovered().join("later")).unwrap();
    let (_, o) = e.post("/recovery/execute", json!({"plan": p["id"], "confirm": true})).await;
    assert_eq!(o[0]["outcome"], "failed");
    assert_eq!(std::fs::read_dir(out.path()).unwrap().count(), 0);
}

#[tokio::test]
async fn working_tree_restore_is_off_by_default() {
    let e = env_with(|c| c.allow_worktree_restore = false);
    sample(&e.repos().join("orrery"));
    let id = e.import("orrery").await;
    let (s, v) = e.post(&format!("/repos/{id}/recovery/plan"), json!({"items": [{"commit": "main", "path": "LICENSE"}], "kind": "worktree"})).await;
    assert_eq!(s, 403);
    assert!(v["error"]["hint"].as_str().unwrap().contains("GTM_ALLOW_WORKTREE_RESTORE"));
}

#[tokio::test]
async fn repositories_pointing_outside_the_mount_are_refused() {
    let e = env_with(|_| {});
    let out = sample(&e.dir.path().join("secret"));
    let r = e.repos().join("evil");
    std::fs::create_dir_all(&r).unwrap();
    std::fs::write(r.join(".git"), format!("gitdir: {}/.git\n", out.display())).unwrap();
    let w = e.repos().join("evil2");
    git(e.dir.path(), &["init", "-q", "repos/evil2"]);
    git(&w, &["config", "core.worktree", "/etc"]);
    std::os::unix::fs::symlink(&out, e.repos().join("linked")).unwrap();
    let f = e.get("/discover").await;
    assert!(!f.as_array().unwrap().iter().any(|x| x["name"] == "linked"), "symlinks are not followed");
    for x in f.as_array().unwrap() { let (s, v) = e.post("/repos", json!({"key": x["key"]})).await; assert_eq!(s, 403, "{v}"); }
}

#[tokio::test]
async fn hooks_never_run() {
    let e = env_with(|_| {});
    let r = sample(&e.repos().join("orrery"));
    let flag = e.dir.path().join("ran");
    for h in ["post-checkout", "pre-commit", "post-index-change", "reference-transaction", "post-merge"] {
        let p = r.join(".git/hooks").join(h);
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        std::fs::write(&p, format!("#!/bin/sh\ntouch {}\n", flag.display())).unwrap();
        std::fs::set_permissions(&p, std::os::unix::fs::PermissionsExt::from_mode(0o755)).unwrap();
    }
    // A filter that would run a command if Git attributes were honoured.
    git(&r, &["config", "filter.x.clean", &format!("touch {}", flag.display())]);
    std::fs::write(r.join(".git/info/attributes"), "* filter=x\n").unwrap();
    std::fs::write(r.join("README.md"), "edit\n").unwrap();
    let id = e.import("orrery").await;
    e.get(&format!("/repos/{id}/compare?from=HEAD&to=WORKTREE")).await;
    let (_, p) = e.post(&format!("/repos/{id}/recovery/plan"), json!({"items": [{"commit": "v0.1.0", "path": "LICENSE", "dest": "L2"}], "kind": "worktree"})).await;
    e.post("/recovery/execute", json!({"plan": p["id"], "confirm": true, "phrase": "orrery"})).await;
    assert!(!flag.exists());
}

#[tokio::test]
async fn index_is_incremental_and_drops_rewritten_commits() {
    let (e, r, id) = with_sample().await;
    let before = e.get(&format!("/repos/{id}/overview")).await["commits"].as_u64().unwrap();
    std::fs::write(r.join("more.txt"), "x\n").unwrap();
    git(&r, &["add", "-A"]); git(&r, &["commit", "-qm", "One more"]);
    assert_eq!(e.get(&format!("/repos/{id}/refs")).await["stale"], true);
    let (_, v) = e.post(&format!("/repos/{id}/refresh"), json!({})).await;
    let j = e.wait(&v["job"]).await;
    assert_eq!(j["status"], "done");
    assert_eq!(e.get(&format!("/repos/{id}/overview")).await["commits"], before + 1);
    git(&r, &["reset", "-q", "--hard", "HEAD~1"]);
    let (_, v) = e.post(&format!("/repos/{id}/refresh"), json!({})).await;
    e.wait(&v["job"]).await;
    assert_eq!(e.get(&format!("/repos/{id}/overview")).await["commits"], before);
}

#[tokio::test]
async fn unusual_repositories() {
    let e = env_with(|_| {});
    let src = sample(&e.dir.path().join("src"));
    git(e.dir.path(), &["clone", "-q", "--depth", "3", &format!("file://{}", src.display()), "repos/shallow"]);
    git(e.dir.path(), &["clone", "-q", src.to_str().unwrap(), "repos/detached"]);
    git(&e.repos().join("detached"), &["checkout", "-q", "v0.1.0"]);
    git(e.dir.path(), &["init", "-q", "repos/empty"]);
    let l = e.repos().join("lfs");
    git(e.dir.path(), &["init", "-q", "-b", "main", "repos/lfs"]);
    std::fs::write(l.join("big.bin"), "version https://git-lfs.github.com/spec/v1\noid sha256:4d7a214614ab2935c943f9e0ff69d22eadbb8f32b1258daaa5e2ca24d17e2393\nsize 12345\n").unwrap();
    std::os::unix::fs::symlink("/etc/passwd", l.join("link")).unwrap();
    git(&l, &["add", "-A"]);
    git(&l, &["update-index", "--add", "--cacheinfo", &format!("160000,{},vendor", git(&src, &["rev-parse", "HEAD"]))]);
    git(&l, &["commit", "-qm", "Pointers"]);

    let s = e.import("shallow").await;
    assert_eq!(e.get(&format!("/repos/{s}/refs")).await["shallow"], true);
    let t = e.get(&format!("/repos/{s}/timeline")).await;
    let first = e.get(&format!("/repos/{s}/commits/{}", t["oid"][0].as_str().unwrap())).await;
    assert!(first["diff"]["files"].as_u64().unwrap() > 0);
    let d = e.import("detached").await;
    assert_eq!(e.get(&format!("/repos/{d}/refs")).await["detached"], true);
    let m = e.import("empty").await;
    assert_eq!(e.get(&format!("/repos/{m}/overview")).await["empty"], true);
    let l = e.import("lfs").await;
    let t = e.get(&format!("/repos/{l}/tree?commit=main")).await;
    let kinds: Vec<_> = t["entries"].as_array().unwrap().iter().map(|x| x["kind"].as_str().unwrap()).collect();
    assert_eq!(kinds, ["file", "symlink", "submodule"]);
    assert_eq!(e.get(&format!("/repos/{l}/file?commit=main&path=big.bin")).await["lfs"], true);
    assert_eq!(e.try_get(&format!("/repos/{l}/file?commit=main&path=vendor")).await.0, 400);
    // A symlink blob is recovered as plain text, never as a link.
    let (_, p) = e.post(&format!("/repos/{l}/recovery/plan"), json!({"items": [{"commit": "main", "path": "link"}], "kind": "directory", "folder": "x"})).await;
    e.post("/recovery/execute", json!({"plan": p["id"], "confirm": true})).await;
    assert!(std::fs::symlink_metadata(e.recovered().join("x/link")).unwrap().is_file());
}

#[tokio::test]
async fn bundles_zips_and_the_sample() {
    let e = env_with(|_| {});
    let src = sample(&e.dir.path().join("src"));
    let (_, v) = e.post("/repos/sample", json!({})).await;
    assert_eq!(e.wait(&v["job"]).await["status"], "done");
    let id = v["repo"]["id"].as_str().unwrap();
    assert_eq!(v["repo"]["source"], "sample");
    let t = e.get(&format!("/repos/{id}/timeline")).await;
    assert_eq!(t["oid"].as_array().unwrap().len().to_string(), git(&src, &["rev-list", "--all", "--count"]));
    assert_eq!(e.get(&format!("/repos/{id}/refs")).await["head_branch"], "main");
    let h = [("host", "localhost"), ("x-gtm-request", "1")];
    git(&src, &["bundle", "create", "../part.bundle", "main~2..main"]);
    let part = std::fs::read(e.dir.path().join("part.bundle")).unwrap();
    let (s, b) = e.send("POST", "/api/repos/upload?name=part.bundle", part, &h).await;
    assert!(s == 400 && String::from_utf8_lossy(&b).contains("only part of the history"));
    git(&src, &["archive", "--format=zip", "-o", "../src.zip", "main"]);
    let z = std::fs::read(e.dir.path().join("src.zip")).unwrap();
    let (s, b) = e.send("POST", "/api/repos/upload?name=src.zip", z, &h).await;
    assert!(s == 400 && String::from_utf8_lossy(&b).contains("no .git folder"), "{}", String::from_utf8_lossy(&b));
    let mut bad = std::fs::read(e.app.cfg.sample_bundle.clone()).unwrap();
    let n = bad.len(); bad[n / 2] ^= 0xff;
    assert_eq!(e.send("POST", "/api/repos/upload?name=bad.bundle", bad, &h).await.0, 400);
    assert_eq!(std::fs::read_dir(e.app.cfg.clones_dir()).unwrap().count(), 1, "failed imports leave nothing behind");
}

#[tokio::test]
async fn removing_a_repository_keeps_its_files() {
    let (e, r, id) = with_sample().await;
    let (s, _) = e.send("DELETE", &format!("/api/repos/{id}"), vec![], &[("host", "localhost"), ("x-gtm-request", "1")]).await;
    assert_eq!(s, 200);
    assert!(r.join(".git/HEAD").exists());
    assert_eq!(e.try_get(&format!("/repos/{id}/overview")).await.0, 404);
}

#[tokio::test]
async fn clone_addresses_are_restricted() {
    let e = env_with(|c| c.trusted_git_hosts = vec!["git.lab.local:8443".into()]);
    let c = &e.app.cfg;
    for u in ["https://github.com/a/b.git", "https://git.lab.local:8443/x/y"] { assert!(api::url_allowed(c, u), "{u}"); }
    for u in ["http://github.com/a/b", "git://github.com/a/b", "ssh://git@github.com/a/b", "git@github.com:a/b", "file:///etc", "/etc", "https://127.0.0.1/a", "https://2130706433/a", "https://0x7f.1/a",
        "https://[::1]/a", "https://[::ffff:10.0.0.1]/a", "https://169.254.169.254/latest", "https://localhost/a", "https://intranet/a", "https://10.1.2.3/a", "https://user:pw@github.com/a/b", "https://github.com:22/a/b", "https://git.lab.local/x", "https://metadata.google.internal/x"] {
        assert!(!api::url_allowed(c, u), "{u}");
    }
    let (s, v) = e.post("/repos/clone", json!({"url": "https://tok:SECRET@github.com/a/b"})).await;
    assert!(s == 400 && !v.to_string().contains("SECRET"));
    use std::net::IpAddr;
    for ip in ["10.0.0.1", "100.64.0.1", "192.0.0.1", "198.18.0.1", "240.0.0.1", "fd00::1", "fe80::1", "64:ff9b::a00:1", "::ffff:127.0.0.1", "2002:7f00:1::"] { assert!(!gtm::netguard::is_public(ip.parse::<IpAddr>().unwrap()), "{ip}"); }
    for ip in ["140.82.112.3", "2606:50c0:8000::153"] { assert!(gtm::netguard::is_public(ip.parse::<IpAddr>().unwrap()), "{ip}"); }
}

#[tokio::test]
async fn requests_are_checked() {
    let (e, _, id) = with_sample().await;
    let ok = ("x-gtm-request", "1");
    assert_eq!(e.send("GET", "/api/repos", vec![], &[("host", "evil.example")]).await.0, 403, "DNS rebinding");
    assert_eq!(e.send("DELETE", &format!("/api/repos/{id}"), vec![], &[("host", "localhost")]).await.0, 403, "no CSRF header");
    assert_eq!(e.send("DELETE", &format!("/api/repos/{id}"), vec![], &[("host", "localhost:8083"), ("origin", "https://evil.example"), ok]).await.0, 403, "foreign origin");
    assert_eq!(e.send("POST", "/api/repos", vec![b' '; 2 << 20], &[("host", "localhost"), ok, ("content-type", "application/json")]).await.0, 413);
    for rev in ["--upload-pack=x", "main:README.md", "a%20b", "HEAD%5E%7B/x%7D", "nope"] { let s = e.try_get(&format!("/repos/{id}/commits/{rev}")).await.0; assert!(s == 400 || s == 404, "{rev} {s}"); }
    for p in ["../../etc/passwd", "/etc/passwd", ".git/config", ""] { let s = e.try_get(&format!("/repos/{id}/file?commit=main&path={p}")).await.0; assert!((400..500).contains(&s), "{p} {s}"); }
    let l = env_with(|c| c.rate_per_10s = 10);
    let mut last = 0;
    for _ in 0..14 { last = l.try_get("/repos").await.0; }
    assert_eq!(last, 429);
}

#[tokio::test]
async fn search_and_exports() {
    let (e, r, id) = with_sample().await;
    let s = e.get(&format!("/repos/{id}/search?q=julian")).await;
    assert_eq!(s["deleted"], json!(["orrery/legacy_julian.py"]));
    assert!(s["commit_total"].as_u64().unwrap() >= 1);
    assert_eq!(e.get(&format!("/repos/{id}/search?q=viewer")).await["refs"][0]["name"], "viewer");
    let h = git(&r, &["rev-parse", "--short=8", "v0.1.0^{}"]);
    assert!(e.get(&format!("/repos/{id}/search?q={h}")).await["commits"][0]["oid"].as_str().unwrap().starts_with(&h));
    assert_eq!(e.get(&format!("/repos/{id}/commits?q=100%25")).await["total"], 0, "wildcards are literal");
    let n = git(&r, &["rev-list", "--count", "--author=Mei", "--all"]);
    assert_eq!(e.get(&format!("/repos/{id}/commits?author=mei")).await["total"].to_string(), n);
    for f in ["commits.csv", "commits.json", "commits.md", "branches.csv", "branches.md", "activity.md", "activity.json", "recovery.csv", "recovery.json", "recovery.md", "report.html", "diff.md?a=v0.1.0&b=main"] {
        let (s, b) = e.send("GET", &format!("/api/repos/{id}/export/{f}"), vec![], &[("host", "localhost")]).await;
        assert!(s == 200 && b.len() > 20, "{f}");
    }
    let (_, b) = e.send("GET", &format!("/api/repos/{id}/export/commits.csv?author=mei"), vec![], &[("host", "localhost")]).await;
    assert_eq!((String::from_utf8(b).unwrap().lines().count() - 1).to_string(), n);
}

/// 20,000 commits written with git fast-import.
#[tokio::test(flavor = "multi_thread")]
async fn large_history() {
    use std::{fmt::Write as _, io::Write as _};
    let e = env_with(|_| {});
    let r = e.repos().join("large");
    git(e.dir.path(), &["init", "-q", "-b", "main", "repos/large"]);
    let mut s = String::new();
    for i in 0..20_000 {
        let body = format!("value {i}\n");
        let _ = write!(s, "commit refs/heads/main\ncommitter Bot{} <b{}@example.org> {} +0000\ndata 9\nstep {i:04}\nM 100644 inline d{}/f{}.txt\ndata {}\n{body}\n", i % 7, i % 7, 1_600_000_000 + i * 600, i % 40, i % 900, body.len());
    }
    let s = s.lines().map(|l| if let Some(n) = l.strip_prefix("step ") { format!("step {:0>4}", n.parse::<u32>().unwrap() % 10_000) } else { l.into() }).collect::<Vec<_>>().join("\n");
    let mut c = Command::new("git").arg("-C").arg(&r).args(["fast-import", "--quiet"]).stdin(std::process::Stdio::piped()).spawn().unwrap();
    c.stdin.take().unwrap().write_all((s + "\n").as_bytes()).unwrap();
    assert!(c.wait().unwrap().success());
    let t = std::time::Instant::now();
    let id = e.import("large").await;
    println!("indexed 20000 commits in {:?}", t.elapsed());
    let t = std::time::Instant::now();
    assert_eq!(e.get(&format!("/repos/{id}/overview")).await["commits"], 20_000);
    println!("overview {:?}", t.elapsed());
    for p in ["graph?offset=15000", "commits?offset=19900&q=step", "state?commit=main~9000", "deleted", "timeline", "history?commit=main&path=d0/f0.txt"] {
        let t = std::time::Instant::now();
        e.get(&format!("/repos/{id}/{p}")).await;
        println!("{p} {:?}", t.elapsed());
        assert!(t.elapsed() < Duration::from_secs(5), "{p}");
    }
}

#[tokio::test]
async fn indexing_can_be_cancelled_and_resumed() {
    let (e, _, id) = with_sample().await;
    let job = e.app.jobs.start("index", Some("x".into()));
    job.cancel.store(true, std::sync::atomic::Ordering::Relaxed);
    e.app.db.get().unwrap().execute("UPDATE commits SET files=NULL", []).unwrap();
    assert_eq!(gtm::indexer::run(&e.app, &id, &job).unwrap_err().code, "cancelled");
    assert_eq!(e.app.repo_row(&id).unwrap().status, "interrupted");
    let (_, v) = e.post(&format!("/repos/{id}/refresh"), json!({})).await;
    assert_eq!(e.wait(&v["job"]).await["status"], "done");
}

#[tokio::test]
async fn joined_identities_change_the_counts_but_not_the_commits() {
    let (e, r, id) = with_sample().await;
    let v = e.get(&format!("/repos/{id}/identities")).await;
    assert_eq!(v["identities"].as_array().unwrap().len(), 4);
    let (s, v) = e.post(&format!("/repos/{id}/identities"), json!([{"name": "Mei & Ravi", "keys": ["mei@orrery.example", "ravi@orrery.example"]}])).await;
    assert_eq!(s, 200, "{v}");
    let o = e.get(&format!("/repos/{id}/overview")).await;
    assert_eq!(o["contributor_count"], 3);
    let n = |a: &str| git(&r, &["rev-list", "--all", "--count", &format!("--author={a}")]).parse::<u64>().unwrap();
    assert_eq!(e.get(&format!("/repos/{id}/commits?person=mei@orrery.example")).await["total"], n("mei@") + n("ravi@"));
    let c = e.get(&format!("/repos/{id}/commits?author=ravi@")).await;
    assert!(c["commits"].as_array().unwrap().iter().all(|c| c["author"] == "Ravi Menon"), "recorded authorship is untouched");
    assert_eq!(e.post(&format!("/repos/{id}/identities"), json!([{"name": "x", "keys": ["a"]}, {"name": "y", "keys": ["a"]}])).await.0, 400);
    e.post(&format!("/repos/{id}/identities"), json!([])).await;
    assert_eq!(e.get(&format!("/repos/{id}/overview")).await["contributor_count"], 4);
}

#[tokio::test]
async fn lives_rebuild_the_exact_tree_at_every_main_line_commit() {
    let (e, r, id) = with_sample().await;
    let v = e.get(&format!("/repos/{id}/lives?ref=main")).await;
    let line = git(&r, &["rev-list", "--first-parent", "--reverse", "main"]);
    let paths = v["paths"].as_array().unwrap();
    for (i, o) in line.lines().enumerate() {
        assert_eq!(v["commits"][i]["oid"], o);
        let mut ours: Vec<&str> = paths.iter().filter(|p| p[1].as_i64().unwrap() <= i as i64 && (p[2].as_i64().unwrap() < 0 || p[2].as_i64().unwrap() > i as i64)).map(|p| p[0].as_str().unwrap()).collect();
        ours.sort();
        let t = git(&r, &["-c", "core.quotepath=off", "ls-tree", "-r", "--name-only", o]);
        let mut theirs: Vec<&str> = t.lines().collect(); theirs.sort();
        assert_eq!(ours, theirs, "{o}");
    }
}

#[tokio::test]
async fn analytics_agree_with_git() {
    let (e, r, id) = with_sample().await;
    let v = e.get(&format!("/repos/{id}/analytics?ref=main")).await;
    let (mut a, mut d) = (0u64, 0u64);
    for l in git(&r, &["log", "main", "--no-merges", "-M", "--numstat", "--format="]).lines().filter(|l| !l.is_empty()) { let p: Vec<_> = l.split('\t').collect(); a += p[0].parse().unwrap_or(0); d += p[1].parse().unwrap_or(0); }
    assert_eq!([&v["adds"], &v["dels"]], [&json!(a), &json!(d)]);
    let mut days: std::collections::BTreeMap<String, u64> = Default::default();
    for l in git(&r, &["log", "main", "--format=%ad", "--date=short"]).lines() { *days.entry(l.into()).or_default() += 1; }
    assert_eq!(v["days"].as_array().unwrap().iter().map(|x| (x[0].as_str().unwrap().to_string(), x[1].as_u64().unwrap())).collect::<std::collections::BTreeMap<_, _>>(), days, "author-local days");
    let hours: u64 = v["punch"].as_array().unwrap().iter().flat_map(|x| x.as_array().unwrap()).map(|x| x.as_u64().unwrap()).sum();
    assert_eq!(v["commits"], hours);
    let f = e.get(&format!("/repos/{id}/analytics?ref=main&path=viewer&without=png&since=2024-04-01")).await;
    assert!(f["files"].as_array().unwrap().iter().all(|x| x[0].as_str().unwrap().starts_with("viewer/") && !x[0].as_str().unwrap().ends_with("png")));
}

#[tokio::test]
async fn branch_relationships_agree_with_git() {
    let (e, r, id) = with_sample().await;
    let v = e.get(&format!("/repos/{id}/branches")).await;
    for b in v["branches"].as_array().unwrap() {
        let n = b["name"].as_str().unwrap();
        let lr = git(&r, &["rev-list", "--left-right", "--count", &format!("main...{n}")]);
        assert_eq!(format!("{}\t{}", b["behind"], b["ahead"]), lr, "{n}");
        assert_eq!(b["fork"], git(&r, &["merge-base", "main", n]), "{n}");
        let merged = git(&r, &["branch", "--merged", "main", "--format=%(refname:short)"]).lines().any(|x| x == n);
        assert_eq!(b["ahead"] == 0, merged);
    }
    let past: Vec<_> = v["past"].as_array().unwrap().iter().map(|p| p["oid"].as_str().unwrap()).collect();
    assert_eq!(past.join("\n"), git(&r, &["rev-list", "--first-parent", "--merges", "main"]));
    assert!(v["past"].as_array().unwrap().iter().any(|p| p["name"] == "hotfix-eccentricity"), "a deleted branch is known from its merge message");
}

#[tokio::test]
async fn impact_lens_and_architecture_cite_real_imports() {
    let (e, r, id) = with_sample().await;
    let mv = git(&r, &["log", "-1", "--format=%H", "--grep=move the maths", "main"]);
    let v = e.get(&format!("/repos/{id}/impact?commit={mv}")).await;
    let g = e.get(&format!("/repos/{id}/architecture?commit=main&base=v0.1.0")).await;
    assert!(g["edges"].as_array().unwrap().iter().any(|x| x[0] == "tests/test_kepler.py" && x[1] == "orrery/core/kepler.py"));
    for x in g["edges"].as_array().unwrap().iter().filter(|x| x[4] != "removed") {
        let t = git(&r, &["show", &format!("main:{}", x[0].as_str().unwrap())]);
        let line = t.lines().nth(x[2].as_u64().unwrap() as usize - 1).unwrap();
        let stem = x[1].as_str().unwrap().rsplit('/').next().unwrap().split('.').next().unwrap().to_string();
        assert!(line.contains(&stem), "{x} is not supported by “{line}”");
    }
    assert!(v["users"].as_array().unwrap().iter().any(|u| u["to"] == "orrery/core/kepler.py"));
    let l = e.get(&format!("/repos/{id}/lens?commit=main&path=orrery/core/kepler.py")).await;
    assert_eq!(l["life"].as_array().unwrap().iter().map(|x| x["oid"].as_str().unwrap()).collect::<Vec<_>>().join("\n"), git(&r, &["log", "--follow", "--format=%H", "main", "--", "orrery/core/kepler.py"]));
    assert_eq!(l["names"], json!(["orrery/core/kepler.py", "orrery/kepler.py"]));
    let d = e.get(&format!("/repos/{id}/lens?commit=main&path=viewer")).await;
    assert_eq!(d["total"].to_string(), git(&r, &["log", "--no-merges", "--full-history", "--format=%H", "main", "--", "viewer"]).lines().count().to_string());
    let gone = e.get(&format!("/repos/{id}/lens?commit=main&path=orrery/legacy_julian.py")).await;
    assert_eq!([&gone["exists"], &gone["life"][0]["change"]["status"]], [&json!(false), &json!("D")]);
    assert_eq!(e.try_get(&format!("/repos/{id}/lens?commit=main&path=nope")).await.0, 404);
}

#[tokio::test]
async fn since_health_pair_and_card() {
    let (e, r, id) = with_sample().await;
    let v = e.get(&format!("/repos/{id}/since?from=v0.1.0&to=v0.3.0")).await;
    assert_eq!(v["commit_total"].to_string(), git(&r, &["rev-list", "--count", "v0.1.0..v0.3.0"]));
    assert_eq!(v["files"], git(&r, &["diff", "--name-only", "-M", "v0.1.0", "v0.3.0"]).lines().count());
    let d = e.get(&format!("/repos/{id}/since?from_day=2024-05-01&to_day=2024-06-01")).await;
    let on = |day: &str| git(&r, &["log", "--first-parent", "--format=%H %ad", "--date=short", "main"]).lines().find(|l| l.split(' ').nth(1).unwrap() <= day).unwrap()[..40].to_string();
    assert_eq!([d["from"]["oid"].as_str().unwrap(), d["to"]["oid"].as_str().unwrap()], [on("2024-05-01"), on("2024-06-01")]);
    assert_eq!(e.try_get(&format!("/repos/{id}/since?from_day=1999-01-01")).await.0, 400);
    let h = e.get(&format!("/repos/{id}/health")).await;
    assert!(h["checks"].as_array().unwrap().iter().all(|c| c["ok"] == true), "{h}");
    let c = e.get(&format!("/repos/{id}/card")).await;
    assert_eq!(c["bins"].as_array().unwrap().iter().map(|b| b.as_u64().unwrap()).sum::<u64>(), c["commits"].as_u64().unwrap());
    git(e.dir.path(), &["clone", "-q", "repos/orrery", "repos/fork"]);
    let l = e.repos().join("other"); git(e.dir.path(), &["init", "-q", "-b", "main", "repos/other"]);
    std::fs::write(l.join("README.md"), "different\n").unwrap(); git(&l, &["add", "-A"]); git(&l, &["commit", "-qm", "Unrelated"]);
    let (f, o) = (e.import("fork").await, e.import("other").await);
    let p = e.get(&format!("/pair?a={id}&b={f}")).await;
    assert_eq!(p["similarity"], 1.0); assert!(p["shared_commits"].as_u64().unwrap() > 0);
    let p = e.get(&format!("/pair?a={id}&b={o}")).await;
    assert_eq!([&p["shared_commits"], &p["same_paths"], &p["identical"]], [&json!(0), &json!(1), &json!(0)]);
}

#[tokio::test]
async fn saved_items_capsules_and_rebuild() {
    let (e, r, id) = with_sample().await;
    let refs = git(&r, &["for-each-ref"]);
    let u = format!("/repos/{id}/saved");
    let (s, b) = e.post(&u, json!({"kind": "bookmark", "name": "Here", "data": {"url": "/r/x/time?at=1"}})).await;
    assert_eq!(s, 200, "{b}");
    assert_eq!(e.post(&u, json!({"id": b["id"], "kind": "bookmark", "name": "There", "data": {"url": "/x"}})).await.0, 200);
    assert_eq!(e.get(&u).await[0]["name"], "There");
    assert_eq!(e.post(&u, json!({"kind": "script", "name": "x", "data": {}})).await.0, 400);
    assert_eq!(e.post(&u, json!({"kind": "bookmark", "name": " ", "data": {}})).await.0, 400);
    let (s, c) = e.post(&format!("/repos/{id}/capsules"), json!({"rev": "v0.2.0", "name": "Light", "notes": "", "tags": "", "description": ""})).await;
    assert_eq!((s, c["oid"].as_str().unwrap()), (200, git(&r, &["rev-parse", "v0.2.0^{commit}"]).as_str()));
    let before = e.get(&format!("/repos/{id}/overview")).await["commits"].clone();
    let (_, j) = e.post(&format!("/repos/{id}/reindex"), json!({})).await;
    assert_eq!(e.wait(&j["job"]).await["status"], "done");
    assert_eq!(e.get(&format!("/repos/{id}/overview")).await["commits"], before);
    assert_eq!(e.get(&format!("/repos/{id}/capsules")).await[0]["available"], true);
    assert_eq!(e.post("/storage/clear", json!({})).await.0, 200);
    assert_eq!(git(&r, &["for-each-ref"]), refs, "nothing is written to Git");
}

/// Unpacks a repository so that single objects can be removed from it.
fn loosen(r: &Path) {
    let (p, t) = (r.join(".git/objects/pack"), r.join("packs"));
    if std::fs::read_dir(&p).is_ok_and(|mut d| d.next().is_some()) {
        std::fs::rename(&p, &t).unwrap();
        for f in std::fs::read_dir(&t).unwrap().flatten().filter(|f| f.path().extension().is_some_and(|x| x == "pack")) {
            assert!(Command::new("sh").arg("-c").arg(format!("git -C '{}' unpack-objects -q < '{}'", r.display(), f.path().display())).status().unwrap().success());
        }
        std::fs::remove_dir_all(t).unwrap();
    }
}
fn lose(r: &Path, rev: &str) { let o = git(r, &["rev-parse", rev]); std::fs::remove_file(r.join(".git/objects").join(&o[..2]).join(&o[2..])).unwrap(); }

#[tokio::test]
async fn lost_objects_do_not_stop_the_import() {
    let e = env_with(|_| {});
    let src = sample(&e.repos().join("whole"));
    let all: Vec<String> = git(&src, &["rev-list", "--all"]).lines().map(Into::into).collect();
    for (name, rev) in [("no-blob", "HEAD:docs/maths.md"), ("no-tree", "v0.2.0^{tree}"), ("no-commit", "v0.1.0~3")] {
        let r = e.repos().join(name);
        git(&e.repos(), &["clone", "-q", "--no-local", "--mirror", "whole", &format!("{name}/.git")]);
        git(&r, &["config", "core.bare", "false"]);
        loosen(&r); lose(&r, rev);
        let id = e.import(name).await;
        let got = e.get(&format!("/repos/{id}/commits?limit=500")).await;
        let n = got["total"].as_u64().unwrap() as usize;
        if name == "no-commit" { assert!(n > 10 && n < all.len(), "{n}"); } else { assert_eq!(n, all.len(), "{name}"); }
        let h = e.get(&format!("/repos/{id}/health")).await;
        let ok = |l: &str| h["checks"].as_array().unwrap().iter().find(|c| c["label"] == l).unwrap()["ok"] == true;
        assert_eq!(ok("Files of every commit can be read"), name == "no-commit", "{name}: {h}");
        assert_eq!(ok("Complete history"), name != "no-commit", "{name}: {h}");
        for v in ["overview", "timeline", "lives", "branches", "analytics", "card", "graph?offset=0&limit=50", "architecture?commit=HEAD", "impact?commit=HEAD", "lens?commit=HEAD&path=README.md", "state?commit=HEAD"] { e.get(&format!("/repos/{id}/{v}")).await; }
        if name == "no-blob" {
            // The change that wrote the lost file is still listed, and reading the file itself is refused with a reason.
            let c = git(&src, &["log", "-1", "--format=%H", "--", "docs/maths.md"]);
            assert!(h["signals"].as_array().unwrap().iter().any(|s| s["id"] == "damage" && s["evidence"].as_array().unwrap().iter().any(|x| x["oid"] == c.as_str())), "{h}");
            assert!(e.get(&format!("/repos/{id}/commits/{c}")).await["diff"]["changes"].as_array().unwrap().iter().any(|x| x["path"] == "docs/maths.md"));
            assert_eq!(e.try_get(&format!("/repos/{id}/file?commit=HEAD&path=docs/maths.md")).await.0, 404);
        }
    }
}

#[tokio::test]
async fn a_deepened_clone_gets_its_older_commits() {
    let e = env_with(|_| {});
    let src = sample(&e.repos().join("whole"));
    git(&e.repos(), &["clone", "-q", "--depth", "3", &format!("file://{}", src.display()), "young"]);
    let id = e.import("young").await;
    git(&e.repos().join("young"), &["fetch", "-q", "--unshallow"]);
    let j = e.post(&format!("/repos/{id}/refresh"), json!({})).await.1;
    assert_eq!(e.wait(&j["job"]).await["status"], "done");
    let full = e.import("whole").await;
    let sum = |v: Value| v["commits"].as_array().unwrap().iter().map(|c| (c["oid"].to_string(), c["adds"].as_u64(), c["dels"].as_u64())).collect::<std::collections::BTreeSet<_>>();
    let (a, b) = (sum(e.get(&format!("/repos/{id}/commits?limit=500&ref=HEAD")).await), sum(e.get(&format!("/repos/{full}/commits?limit=500&ref=main")).await));
    assert_eq!(a, b);
}

#[tokio::test]
async fn the_scene_holds_the_exact_graph() {
    let e = env_with(|_| {});
    let src = sample(&e.repos().join("whole"));
    let id = e.import("whole").await;
    let v = e.get(&format!("/repos/{id}/scene")).await;
    let oid: Vec<&str> = v["oid"].as_array().unwrap().iter().map(|x| x.as_str().unwrap()).collect();
    let n = oid.len();
    // Every parent link, in Git's own order, and nothing else.
    let real: std::collections::BTreeMap<String, Vec<String>> = git(&src, &["log", "--all", "--format=%H %P"]).lines().map(|l| { let mut w = l.split(' ').filter(|x| !x.is_empty()).map(String::from); (w.next().unwrap(), w.collect()) }).collect();
    let nums = |x: &Value| x.as_array().unwrap().iter().map(|y| y.as_u64().unwrap() as usize).collect::<Vec<_>>();
    let ours = (0..n).map(|i| (oid[i].to_string(), nums(&v["parents"][i]).iter().map(|&p| oid[p].to_string()).collect::<Vec<_>>())).collect();
    assert_eq!(real, ours);
    // Lines divide the commits, and each one is a chain of first parents.
    let (line, ls) = (nums(&v["line"]), v["lines"].as_array().unwrap());
    assert_eq!(ls.iter().map(|l| l["n"].as_u64().unwrap() as usize).sum::<usize>(), n);
    for (i, l) in ls.iter().enumerate() {
        let (mut s, first) = (l["tip"].as_u64().unwrap() as usize, l["first"].as_u64().unwrap() as usize);
        let mut k = 1;
        while s != first { assert_eq!(line[s], i); s = nums(&v["parents"][s])[0]; k += 1; }
        assert_eq!(k, l["n"].as_u64().unwrap(), "{l}");
        assert_eq!(l["fork"].as_u64().map(|x| x as usize), nums(&v["parents"][first]).first().copied(), "{l}");
        if let Some(j) = l["join"].as_u64() { assert!(nums(&v["parents"][j as usize])[1..].contains(&(l["tip"].as_u64().unwrap() as usize))); }
    }
    assert_eq!(git(&src, &["rev-list", "--first-parent", "--count", "HEAD"]), ls[0]["n"].to_string());
    // Replay: parents come first, time never runs backwards without a reason, equal seconds share a step.
    let (order, step, time) = (nums(&v["order"]), nums(&v["step"]), v["time"].as_array().unwrap());
    let mut at = vec![0; n]; for (i, &s) in order.iter().enumerate() { at[s] = i; }
    for s in 0..n { for p in nums(&v["parents"][s]) { assert!(at[p] < at[s] && step[p] < step[s]); } }
    for w in order.windows(2) { if step[w[0]] == step[w[1]] { assert_eq!(time[w[0]], time[w[1]]); } }
    assert_eq!(e.get(&format!("/repos/{id}/scene")).await, v, "the same order every time");
}

#[tokio::test]
async fn commits_of_the_same_second_share_a_step() {
    let e = env_with(|_| {});
    let r = e.repos().join("twins"); std::fs::create_dir_all(&r).unwrap();
    git(&r, &["init", "-q", "-b", "main"]);
    git(&r, &["commit", "-q", "--allow-empty", "-m", "root"]);
    git(&r, &["checkout", "-q", "-b", "a"]); git(&r, &["commit", "-q", "--allow-empty", "-m", "a1"]);
    git(&r, &["checkout", "-q", "-b", "b", "main"]); git(&r, &["commit", "-q", "--allow-empty", "-m", "b1"]);
    let id = e.import("twins").await;
    let times = git(&r, &["log", "--all", "--format=%ct"]);
    let v = e.get(&format!("/repos/{id}/scene")).await;
    let i = |m: &str| v["sum"].as_array().unwrap().iter().position(|x| x == m).unwrap();
    let t: Vec<&str> = times.lines().collect();
    // The helper may or may not pin the clock, so the expectation follows the recorded times.
    assert_eq!(v["step"][i("a1")] == v["step"][i("b1")], t[0] == t[1], "{times}");
    assert!(v["step"][i("root")].as_u64() < v["step"][i("a1")].as_u64());
}

#[tokio::test]
async fn a_group_reports_what_git_reports() {
    let e = env_with(|_| {});
    let src = sample(&e.repos().join("whole"));
    let id = e.import("whole").await;
    let (a, b) = (git(&src, &["rev-parse", "rust-core"]), git(&src, &["rev-parse", "eclipses"]));
    let g = e.post(&format!("/repos/{id}/group"), json!({"commits": [a, b]})).await.1;
    let mut real: Vec<String> = git(&src, &["merge-base", "--all", &a, &b]).lines().map(Into::into).collect(); real.sort();
    let mut ours: Vec<String> = g["bases"].as_array().unwrap().iter().map(|c| c["oid"].as_str().unwrap().to_string()).collect(); ours.sort();
    assert_eq!(real, ours);
    for x in g["branches"].as_array().unwrap() { let n = [&a, &b].iter().filter(|o| git(&src, &["branch", "--contains", o, "--format=%(refname:short)"]).lines().any(|l| l == x["name"])).count(); assert_eq!(x["contains"], n); }
    assert_eq!(e.post(&format!("/repos/{id}/group"), json!({"commits": []})).await.0, 400);
    assert_eq!(e.post(&format!("/repos/{id}/group"), json!({"commits": ["ffffffffffffffffffffffffffffffffffffffff"]})).await.0, 404);
    // Fuzzy file search: letters in order.
    let s = e.get(&format!("/repos/{id}/search?q=kplr")).await;
    assert!(s["files"].as_array().unwrap().iter().any(|f| f.as_str().unwrap().ends_with("kepler.py")), "{s}");
}

#[tokio::test]
async fn the_site_opens_on_the_landing_page() {
    let e = env_with(|c| { std::fs::create_dir_all(&c.web_dir).unwrap(); std::fs::write(c.web_dir.join("index.html"), "the app").unwrap(); std::fs::write(c.web_dir.join("welcome.html"), "the landing page").unwrap(); });
    for (path, text) in [("/", "the landing page"), ("/repositories", "the app"), ("/r/abc/overview", "the app"), ("/settings", "the app")] {
        let (s, b) = e.send("GET", path, vec![], &[("host", "localhost")]).await; assert_eq!((s, String::from_utf8_lossy(&b).as_ref()), (200, text), "{path}");
    }
    let old = env_with(|c| { std::fs::create_dir_all(&c.web_dir).unwrap(); std::fs::write(c.web_dir.join("index.html"), "the app").unwrap(); });
    assert_eq!(String::from_utf8_lossy(&old.send("GET", "/", vec![], &[("host", "localhost")]).await.1), "the app");
}

#[tokio::test]
async fn an_online_demo_shows_everything_and_changes_nothing() {
    let seeded = env_with(|_| {}); let r = sample(&seeded.repos().join("orrery")); let id = seeded.import("orrery").await;
    let mut c = seeded.app.cfg.clone(); c.read_only = true; c.allowed_hosts = vec!["*".into()];
    let e = Env { app: App::new(c).unwrap(), dir: tempfile::tempdir().unwrap() }; let site = [("host", "gittime.vercel.app"), ("origin", "https://gittime.vercel.app"), ("x-gtm-request", "1"), ("content-type", "application/json")];
    assert!(r.exists());
    let (s, b) = e.send("GET", &format!("/api/repos/{id}/overview"), vec![], &site).await; assert_eq!(s, 200, "{}", String::from_utf8_lossy(&b));
    assert_eq!(e.send("POST", &format!("/api/repos/{id}/open"), b"{}".to_vec(), &site).await.0, 200);
    for (m, p) in [("POST", "/api/repos/clone".to_string()), ("POST", "/api/repos".into()), ("POST", "/api/repos/sample".into()), ("POST", "/api/repos/upload?name=a".into()), ("POST", "/api/storage/clear".into()), ("POST", "/api/recovery/execute".into()),
        ("POST", format!("/api/repos/{id}/recovery/plan")), ("POST", format!("/api/repos/{id}/capsules")), ("POST", format!("/api/repos/{id}/saved")), ("POST", format!("/api/repos/{id}/identities")), ("POST", format!("/api/repos/{id}/refresh")), ("POST", format!("/api/repos/{id}/reindex")), ("DELETE", format!("/api/repos/{id}"))] {
        let (s, b) = e.send(m, &p, b"{}".to_vec(), &site).await; assert_eq!(s, 403, "{m} {p}"); assert!(String::from_utf8_lossy(&b).contains("online demo"), "{m} {p}");
    }
}

/// One browser that keeps its cookie, and copies of the server that share nothing.
struct Browser { cookie: String }
impl Browser {
    async fn ask(&mut self, e: &Env, method: &str, p: &str, body: Vec<u8>) -> (u16, Value) {
        let mut r = Request::builder().method(method).uri(format!("/api{p}")).header("host", "gittime.vercel.app").header("origin", "https://gittime.vercel.app").header("x-forwarded-proto", "https").header("cookie", &self.cookie);
        if method != "GET" { r = r.header("x-gtm-request", "1").header("content-type", "application/json"); }
        let res = api::router(e.app.clone()).oneshot(r.body(Body::from(body)).unwrap()).await.unwrap();
        if let Some(c) = res.headers().get("set-cookie") { let c = c.to_str().unwrap(); for flag in ["HttpOnly", "Secure", "SameSite=Lax"] { assert!(c.contains(flag), "{c}"); } self.cookie = c.split(';').next().unwrap().into(); }
        (res.status().as_u16(), serde_json::from_slice(&res.into_body().collect().await.unwrap().to_bytes()).unwrap_or(Value::Null))
    }
}
/// Two copies with the same paths, as in two containers from one image, which only differ in what is on their disk.
fn online(at: &std::path::Path) -> Env {
    let e = env_with(|_| {}); let mut c = e.app.cfg.clone(); c.online = true; c.allowed_hosts = vec!["*".into()]; c.max_clone_mb = 20; c.max_upload_mb = 20; c.data_dir = at.join("data");
    Env { app: App::new(c).unwrap(), dir: e.dir }
}

#[tokio::test]
async fn online_visitors_bring_their_own_repositories() {
    let at = tempfile::tempdir().unwrap(); let a = online(at.path());
    let src = sample(&at.path().join("mine")); git(&src, &["bundle", "create", "-q", "../mine.bundle", "--all"]); let file = std::fs::read(at.path().join("mine.bundle")).unwrap();
    let (mut me, mut other) = (Browser { cookie: String::new() }, Browser { cookie: String::new() });
    // A file in one request, on the first copy.
    let (s, v) = me.ask(&a, "POST", "/repos/upload?name=mine.bundle", file.clone()).await; assert_eq!(s, 200, "{v}"); let id = v["id"].as_str().unwrap().to_string();
    let (_, j) = me.ask(&a, "GET", &format!("/jobs/{}", v["job"].as_str().unwrap()), vec![]).await; assert_eq!((j["status"].as_str(), j["repo"].as_str()), (Some("done"), Some(&*id)));
    let count: u64 = git(&src, &["rev-list", "--all", "--count"]).parse().unwrap();
    let (s, v) = me.ask(&a, "GET", &format!("/repos/{id}/overview"), vec![]).await; assert_eq!((s, v["commits"].as_u64()), (200, Some(count)), "{v}");
    // Another visitor sees nothing of it, not even with the address.
    assert_eq!(other.ask(&a, "GET", "/repos", vec![]).await.1, json!([])); 
    for p in ["overview", "timeline", "commits", "refs"] { assert_eq!(other.ask(&a, "GET", &format!("/repos/{id}/{p}"), vec![]).await.0, 404); }
    assert_eq!(other.ask(&a, "GET", &format!("/pair?a={id}&b={id}"), vec![]).await.0, 404);
    // Notes are checked and handed back, never kept.
    let (s, c) = me.ask(&a, "POST", &format!("/repos/{id}/capsules"), json!({"rev": "main", "name": "Here", "notes": "", "tags": "", "description": ""}).to_string().into()).await; assert_eq!((s, c["name"].as_str(), c["available"].as_bool()), (200, Some("Here"), Some(true)), "{c}");
    let (s, c) = me.ask(&a, "POST", &format!("/repos/{id}/saved"), json!({"kind": "bookmark", "name": "Place", "data": {}}).to_string().into()).await; assert_eq!((s, c["name"].as_str()), (200, Some("Place")));
    for k in ["saved", "capsules"] { assert_eq!(me.ask(&a, "GET", &format!("/repos/{id}/{k}"), vec![]).await.1, json!([])); }
    // Nothing that touches the host.
    for (m, p) in [("POST", "/repos".to_string()), ("POST", "/storage/clear".into()), ("POST", "/recovery/execute".into()), ("POST", format!("/repos/{id}/recovery/plan")), ("POST", format!("/repos/{id}/identities"))] { assert_eq!(me.ask(&a, m, &p, b"{}".to_vec()).await.0, 403, "{p}"); }
    let (s, v) = me.ask(&a, "POST", "/repos/clone", json!({"url": "https://github.com/a/b", "token": "SECRET"}).to_string().into()).await; assert!(s == 403 && !v.to_string().contains("SECRET"));
    for u in ["https://127.0.0.1/a/b", "https://169.254.169.254/a/b", "http://github.com/a/b", "file:///etc"] { assert!(matches!(me.ask(&a, "POST", "/repos/clone", json!({"url": u}).to_string().into()).await.0, 400 | 403), "{u}"); }
    // A made-up cookie cannot reach the local network either.
    let mut bad = Browser { cookie: format!("gtm_repos={}", hex::encode("a\nhttps://169.254.169.254/x/y\ny\n0")) }; let (_, l) = bad.ask(&a, "GET", "/repos", vec![]).await; let bid = l[0]["id"].as_str().unwrap().to_string();
    assert_eq!(bad.ask(&a, "GET", &format!("/repos/{bid}/overview"), vec![]).await.0, 403);
    let mut bad = Browser { cookie: format!("gtm_repos={}", hex::encode("f\n0123456789abcdef\n../../up\n0")) }; assert_eq!(bad.ask(&a, "GET", "/repos", vec![]).await.1, json!([]));

    // The next request reaches a copy with an empty disk. The list is there, and the file is asked for again.
    drop(a); std::fs::rename(at.path().join("data"), at.path().join("first")).unwrap(); let b = online(at.path());
    let (_, l) = me.ask(&b, "GET", "/repos", vec![]).await; assert_eq!((l[0]["id"].as_str(), l[0]["name"].as_str()), (Some(&*id), Some("mine")));
    let (s, v) = me.ask(&b, "GET", &format!("/repos/{id}/overview"), vec![]).await; assert_eq!((s, v["error"]["code"].as_str()), (409, Some("send_again")), "{v}");
    // Now in pieces, one of which is lost on the way.
    let k = "0123456789abcdef0123456789abcdef"; let half = file.len() / 2;
    assert_eq!(me.ask(&b, "POST", &format!("/repos/upload/part?key={k}&n=0"), file[..half].to_vec()).await.0, 200);
    let fin = || json!({"key": k, "count": 2, "name": "mine.bundle"}).to_string().into_bytes();
    let (s, v) = me.ask(&b, "POST", "/repos/upload/finish", fin()).await; assert_eq!((s, &v["missing"]), (409, &json!([1])));
    assert_eq!(me.ask(&b, "POST", &format!("/repos/upload/part?key={k}&n=1"), file[half..].to_vec()).await.0, 200);
    let (s, v) = me.ask(&b, "POST", "/repos/upload/finish", fin()).await; assert_eq!((s, v["id"].as_str()), (200, Some(&*id)), "the same file gets the same id: {v}");
    assert_eq!(me.ask(&b, "GET", &format!("/repos/{id}/overview"), vec![]).await.1["commits"].as_u64(), Some(count));
    assert_eq!(me.ask(&b, "POST", "/repos/upload/part?key=../../x&n=1", vec![1]).await.0, 400);
    assert_eq!(me.ask(&b, "GET", "/repos", vec![]).await.1.as_array().unwrap().len(), 1);
    assert_eq!(me.ask(&b, "DELETE", &format!("/repos/{id}"), vec![]).await.0, 200); assert_eq!(me.ask(&b, "GET", "/repos", vec![]).await.1, json!([])); assert_eq!(me.ask(&b, "GET", &format!("/repos/{id}/overview"), vec![]).await.0, 404);
}

#[tokio::test]
async fn a_zip_with_its_git_folder_is_opened() {
    let e = env_with(|_| {}); let src = sample(&e.dir.path().join("proj")); let (d, h) = (e.dir.path().to_path_buf(), [("host", "localhost"), ("x-gtm-request", "1")]);
    std::fs::write(src.join(".git/hooks/post-checkout"), "#!/bin/sh\ntouch /tmp/gtm-hook-ran\n").unwrap();
    std::fs::create_dir_all(src.join(".git/objects/info")).unwrap(); std::fs::write(src.join(".git/objects/info/alternates"), "/etc\n").unwrap();
    assert!(Command::new("python3").args(["-c", "import shutil,sys;shutil.make_archive(sys.argv[1],'zip',sys.argv[2],'proj')"]).arg(d.join("proj")).arg(&d).status().unwrap().success());
    let (s, b) = e.send("POST", "/api/repos/upload?name=proj.zip", std::fs::read(d.join("proj.zip")).unwrap(), &h).await; let v: Value = serde_json::from_slice(&b).unwrap(); assert_eq!(s, 200, "{v}");
    assert_eq!(e.wait(&v["job"]).await["status"], "done"); let id = v["repo"]["id"].as_str().unwrap();
    assert_eq!(e.get(&format!("/repos/{id}/timeline")).await["oid"].as_array().unwrap().len().to_string(), git(&src, &["rev-list", "--all", "--count"]));
    assert_eq!(e.get(&format!("/repos/{id}/refs")).await["head_branch"], "main");
    let got = std::fs::read_dir(e.app.cfg.clones_dir()).unwrap().next().unwrap().unwrap().path();
    git(&src, &["bundle", "create", "-q", "../inner.bundle", "--all"]); std::fs::create_dir(d.join("pack")).unwrap(); std::fs::rename(d.join("inner.bundle"), d.join("pack/inner.bundle")).unwrap();
    assert!(Command::new("python3").args(["-c", "import shutil,sys;shutil.make_archive(sys.argv[1],'zip',sys.argv[2],'pack')"]).arg(d.join("pack")).arg(&d).status().unwrap().success());
    let (s, b) = e.send("POST", "/api/repos/upload?name=pack.zip", std::fs::read(d.join("pack.zip")).unwrap(), &h).await; let v: Value = serde_json::from_slice(&b).unwrap(); assert_eq!((s, v["repo"]["name"].as_str()), (200, Some("inner")), "{v}");
    assert!(!got.join("hooks/post-checkout").exists() && !got.join("objects/info/alternates").exists() && !got.join("README.md").exists());
}
