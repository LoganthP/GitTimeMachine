//! HTTP surface. Handlers validate input, move blocking work off the async runtime and return JSON.
use crate::{error::{AppError, Result}, exports, gitops::{self, Side}, index::{Index, NONE}, indexer, ingest, insight, netguard, recovery, security, visitors, App, Shared};
use axum::{body::Body, extract::{DefaultBodyLimit, Path, Query, State}, http::{header, HeaderMap, StatusCode}, middleware, response::{IntoResponse, Response}, routing::{delete, get, post}, Json, Router};
use futures_util::StreamExt;
use git2::Oid;
use rusqlite::types::Value as Sql;
use serde::Deserialize;
use serde_json::{json, Value};
use std::{collections::{HashMap, HashSet}, sync::atomic::Ordering::Relaxed};
use tower_http::{compression::CompressionLayer, services::{ServeDir, ServeFile}};

#[path = "observatory.rs"]
mod observatory;
type Res = Result<Json<Value>>;

async fn work<T: Send + 'static>(app: &Shared, f: impl FnOnce(&App) -> Result<T> + Send + 'static) -> Result<T> {
    let _slot = app.git_slots.acquire().await.map_err(AppError::internal)?;
    let a = app.clone();
    tokio::task::spawn_blocking(move || f(&a)).await?
}

pub fn router(app: Shared) -> Router {
    let web = ServeDir::new(&app.cfg.web_dir).fallback(ServeFile::new(app.cfg.web_dir.join("index.html")));
    // The landing page has the address of the site. The app starts at /repositories.
    let landing = app.cfg.web_dir.join("welcome.html");
    let upload_limit = (app.cfg.max_upload_mb as usize) << 20;
    let r = Router::new()
        .route("/repos/{id}/capsules", get(observatory::list).post(observatory::save))
        .route("/repos/{id}/capsules/{key}", delete(observatory::remove))
        .route("/repos/{id}/identities", get(identities).post(set_identities)).route("/repos/{id}/analytics", get(analytics)).route("/repos/{id}/lives", get(lives))
        .route("/repos/{id}/branches", get(branches)).route("/repos/{id}/impact", get(impact)).route("/repos/{id}/lens", get(lens)).route("/repos/{id}/architecture", get(architecture))
        .route("/repos/{id}/since", get(since)).route("/repos/{id}/scene", get(scene)).route("/repos/{id}/group", post(group)).route("/repos/{id}/health", get(health_of)).route("/repos/{id}/card", get(card))
        .route("/repos/{id}/saved", get(saved).post(save)).route("/repos/{id}/saved/{key}", delete(unsave)).route("/repos/{id}/reindex", post(reindex))
        .route("/pair", get(pair)).route("/storage", get(storage)).route("/storage/clear", post(clear_cache))
        .route("/health", get(health)).route("/config", get(config)).route("/discover", get(discover))
        .route("/repos", get(repos).post(register)).route("/repos/clone", post(clone)).route("/repos/sample", post(sample))
        .route("/repos/upload", post(upload).layer(DefaultBodyLimit::max(upload_limit)))
        .route("/repos/upload/part", post(part).layer(DefaultBodyLimit::max(5 << 20))).route("/repos/upload/finish", post(finish))
        .route("/repos/{id}", delete(remove)).route("/repos/{id}/open", post(open)).route("/repos/{id}/refresh", post(refresh))
        .route("/jobs/{id}", get(job)).route("/jobs/{id}/cancel", post(cancel))
        .route("/repos/{id}/overview", get(overview)).route("/repos/{id}/refs", get(refs))
        .route("/repos/{id}/commits", get(commits)).route("/repos/{id}/commits/{rev}", get(commit))
        .route("/repos/{id}/timeline", get(timeline)).route("/repos/{id}/state", get(state))
        .route("/repos/{id}/graph", get(graph)).route("/repos/{id}/graph/matches", get(graph_matches)).route("/repos/{id}/graph/relatives", get(relatives))
        .route("/repos/{id}/tree", get(tree)).route("/repos/{id}/file", get(file)).route("/repos/{id}/raw", get(raw))
        .route("/repos/{id}/history", get(history)).route("/repos/{id}/blame", get(blame))
        .route("/repos/{id}/compare", get(compare)).route("/repos/{id}/compare/file", get(compare_file))
        .route("/repos/{id}/deleted", get(deleted)).route("/repos/{id}/search", get(search))
        .route("/repos/{id}/export/{file}", get(export)).route("/repos/{id}/recovery/plan", post(plan))
        .route("/recovery/execute", post(execute)).route("/recovery/log", get(recovery_log))
        .fallback(|| async { AppError::missing("There is no such API endpoint.") })
        .layer(DefaultBodyLimit::max(1 << 20));
    // The upload route keeps its own, larger limit because route layers run closer to the handler.
    let r = if app.cfg.online { r.layer(middleware::from_fn_with_state(app.clone(), arrive)) } else { r };
    let mut pages = Router::new().nest("/api", r);
    if landing.is_file() { pages = pages.route_service("/", ServeFile::new(landing)); }
    pages.fallback_service(web).layer(CompressionLayer::new())
        .layer(middleware::from_fn_with_state(app.clone(), security::guard)).with_state(app)
}

async fn health(State(app): State<Shared>) -> Res {
    work(&app, |a| { a.db.get()?.query_row("SELECT 1", [], |_| Ok(()))?; Ok(()) }).await?;
    Ok(Json(json!({"status": "ok", "version": env!("CARGO_PKG_VERSION")})))
}
async fn config(State(app): State<Shared>) -> Res {
    let c = &app.cfg;
    let (a, b, d) = git2::Version::get().libgit2_version();
    let libgit2 = format!("{a}.{b}.{d}");
    Ok(Json(json!({"version": env!("CARGO_PKG_VERSION"), "allow_worktree_restore": c.allow_worktree_restore, "allow_clone": c.allow_clone && !c.read_only, "read_only": c.read_only, "online": c.online, "trusted_git_hosts": c.trusted_git_hosts,
        "max_clone_mb": c.max_clone_mb, "max_upload_mb": c.max_upload_mb, "max_recover_mb": c.max_recover_mb, "sample": c.sample_bundle.is_file(),
        "libgit2": libgit2})))
}
async fn discover(State(app): State<Shared>) -> Res { Ok(Json(json!(work(&app, |a| a.discover()).await?))) }
async fn repos(State(app): State<Shared>, h: HeaderMap) -> Res {
    if app.cfg.online { return work(&app, move |a| Ok(Json(json!(visitors::repos(a, &h)?)))).await; }
    work(&app, |a| Ok(Json(json!(a.repos()?.into_iter().map(|r| { let j = a.jobs.for_repo(&r.id).map(|j| j.id.clone()); let mut v = json!(r); v["job"] = json!(j); v }).collect::<Vec<_>>())))).await
}
#[derive(Deserialize)]
struct Register { key: String }
async fn register(State(app): State<Shared>, Json(b): Json<Register>) -> Res {
    let r = work(&app, move |a| a.register_key(&b.key)).await?;
    let j = indexer::spawn(&app, &r.id)?;
    Ok(Json(json!({"repo": r, "job": j.id})))
}
#[derive(Deserialize)]
struct CloneReq { url: String, #[serde(flatten)] creds: ingest::Creds }
async fn clone(State(app): State<Shared>, h: HeaderMap, Json(b): Json<CloneReq>) -> std::result::Result<Response, AppError> {
    if app.cfg.online {
        if b.creds.token.is_some() || b.creds.username.is_some() { return Err(AppError::denied("Private repositories cannot be opened online.").hint("Never enter a token on a public website. Run GitTimeMachine on your own computer for private repositories.")); }
        let k = visitors::address(&app, &b.url)?; let list = visitors::with(visitors::list(&h), k.clone())?;
        visitors::ensure(&app, &k).await?; return Ok(kept(&app, &h, &k, list));
    }
    let j = ingest::clone(&app, &b.url, b.creds).await?; Ok(Json(json!({"job": j.id})).into_response())
}
/// The answer once a repository is there. The task is over, and its name says so, because the next question may reach another copy of the server.
fn kept(app: &App, h: &HeaderMap, k: &visitors::Kept, list: Vec<visitors::Kept>) -> Response {
    let id = k.id(app); ([(header::SET_COOKIE, visitors::cookie(&list, h))], Json(json!({"job": format!("done.{id}"), "id": id}))).into_response()
}
/// Before a request reaches a repository, this copy of the server gets hold of it.
async fn arrive(State(app): State<Shared>, req: axum::extract::Request, next: middleware::Next) -> Response {
    let p = req.uri().path().trim_start_matches("/api").to_string(); let mut want: Vec<String> = vec![];
    if let Some(id) = p.strip_prefix("/repos/").and_then(|x| x.split('/').next()) { if req.method() != axum::http::Method::DELETE || p.matches('/').count() > 2 { want.push(id.into()); } }
    if p == "/pair" { want.extend(url::form_urlencoded::parse(req.uri().query().unwrap_or("").as_bytes()).filter(|(k, _)| k == "a" || k == "b").map(|(_, v)| v.into_owned())); }
    if !want.is_empty() {
        let list = visitors::list(req.headers());
        for id in want.iter().filter(|w| w.len() == 16 && w.bytes().all(|b| b.is_ascii_hexdigit())) {
            if visitors::shared(&app, id) { continue; }
            // Nobody gets to see what another visitor opened, not even with its address.
            let Some(k) = list.iter().find(|k| k.id(&app) == *id) else { return AppError::missing("This repository is not in your list.").hint("Add it on the Repositories page. The online version keeps a list for each browser.").into_response(); };
            if let Err(e) = visitors::ensure(&app, k).await { return e.into_response(); }
        }
    }
    next.run(req).await
}
#[derive(Deserialize)]
struct Part { key: String, n: usize }
fn parts(app: &App, key: &str) -> Result<std::path::PathBuf> {
    if !(16..=64).contains(&key.len()) || !key.bytes().all(|b| b.is_ascii_hexdigit()) { return Err(AppError::bad("This upload has no valid name.")); }
    Ok(app.cfg.tmp_dir().join(format!("parts-{key}")))
}
/// A file in pieces, for hosts that limit the size of one request.
async fn part(State(app): State<Shared>, Query(q): Query<Part>, body: axum::body::Bytes) -> Res {
    if !app.cfg.online { return Err(AppError::missing("There is no such API endpoint.")); }
    if q.n as u64 > app.cfg.max_upload_mb { return Err(AppError::new(StatusCode::PAYLOAD_TOO_LARGE, "too_large", format!("The file is larger than the {} MB limit.", app.cfg.max_upload_mb))); }
    let d = parts(&app, &q.key)?; work(&app, visitors::sweep).await?; tokio::fs::create_dir_all(&d).await?; tokio::fs::write(d.join(q.n.to_string()), &body).await?; Ok(Json(json!({"ok": true})))
}
#[derive(Deserialize)]
struct Finish { key: String, count: usize, #[serde(default)] name: String }
async fn finish(State(app): State<Shared>, h: HeaderMap, Json(b): Json<Finish>) -> std::result::Result<Response, AppError> {
    if !app.cfg.online { return Err(AppError::missing("There is no such API endpoint.")); }
    let d = parts(&app, &b.key)?; let missing: Vec<usize> = (0..b.count.min(2000)).filter(|n| !d.join(n.to_string()).is_file()).collect();
    if !missing.is_empty() { return Ok((StatusCode::CONFLICT, Json(json!({"error": {"code": "parts", "message": "Some pieces of the file did not arrive.", "hint": "Try again."}, "missing": missing}))).into_response()); }
    let (dir, count) = (d.clone(), b.count);
    let got = async {
        let whole = tokio::task::spawn_blocking(move || -> Result<std::path::PathBuf> { let p = dir.join("whole"); let mut f = std::fs::File::create(&p)?; for n in 0..count { std::io::copy(&mut std::fs::File::open(dir.join(n.to_string()))?, &mut f)?; } Ok(p) }).await??;
        if tokio::fs::metadata(&whole).await?.len() > app.cfg.max_upload_mb << 20 { return Err(AppError::new(StatusCode::PAYLOAD_TOO_LARGE, "too_large", format!("The file is larger than the {} MB limit.", app.cfg.max_upload_mb))); }
        visitors::file(&app, whole, &b.name).await
    }.await;
    let _ = tokio::fs::remove_dir_all(&d).await;
    let k = got?; let list = visitors::with(visitors::list(&h), k.clone())?; Ok(kept(&app, &h, &k, list))
}
async fn sample(State(app): State<Shared>) -> Res {
    let r = work(&app, ingest::sample).await?;
    let j = indexer::spawn(&app, &r.id)?;
    Ok(Json(json!({"repo": r, "job": j.id})))
}
#[derive(Deserialize)]
struct Named { #[serde(default)] name: String }
async fn upload(State(app): State<Shared>, h: HeaderMap, Query(q): Query<Named>, body: Body) -> std::result::Result<Response, AppError> {
    use tokio::io::AsyncWriteExt;
    let tmp = app.cfg.tmp_dir().join(format!("{}.upload", crate::registry::random_id()));
    let limit = app.cfg.max_upload_mb << 20;
    let got: Result<()> = async {
        let mut f = tokio::fs::OpenOptions::new().write(true).create_new(true).open(&tmp).await?;
        let (mut s, mut n) = (body.into_data_stream(), 0u64);
        while let Some(c) = s.next().await {
            let c = c.map_err(|_| AppError::bad("The upload was interrupted."))?;
            n += c.len() as u64;
            if n > limit { return Err(AppError::new(StatusCode::PAYLOAD_TOO_LARGE, "too_large", format!("The file is larger than the {} MB limit.", limit >> 20)).hint("Mount the repository folder instead, or raise GTM_MAX_UPLOAD_MB.")); }
            f.write_all(&c).await?;
        }
        f.sync_all().await?;
        Ok(())
    }.await;
    if app.cfg.online {
        let r = match got { Ok(()) => visitors::file(&app, tmp.clone(), &q.name).await, Err(e) => Err(e) };
        let _ = tokio::fs::remove_file(&tmp).await;
        let k = r?; let list = visitors::with(visitors::list(&h), k.clone())?; return Ok(kept(&app, &h, &k, list));
    }
    let t = tmp.clone();
    let r = match got { Ok(()) => work(&app, move |a| ingest::upload(a, &t, &q.name)).await, Err(e) => Err(e) };
    let _ = tokio::fs::remove_file(&tmp).await;
    let r = r?;
    let j = indexer::spawn(&app, &r.id)?;
    Ok(Json(json!({"repo": r, "job": j.id})).into_response())
}
async fn remove(State(app): State<Shared>, Path(id): Path<String>, h: HeaderMap) -> std::result::Result<Response, AppError> {
    if app.cfg.online {
        let mut l = visitors::list(&h); let n = l.len(); l.retain(|k| k.id(&app) != id);
        if l.len() == n { return Err(AppError::denied("This repository belongs to the site and stays in the list.")); }
        return Ok(([(header::SET_COOKIE, visitors::cookie(&l, &h))], Json(json!({"removed": true}))).into_response());
    }
    work(&app, move |a| { a.repo_row(&id)?; a.unregister(&id) }).await?; Ok(Json(json!({"removed": true})).into_response())
}
async fn open(State(app): State<Shared>, Path(id): Path<String>) -> Res {
    work(&app, move |a| { a.repo_row(&id)?; a.db.get()?.execute("UPDATE repos SET opened_at=?2 WHERE id=?1", rusqlite::params![id, crate::db::now()])?; Ok(Json(json!({"ok": true}))) }).await
}
#[derive(Deserialize)]
struct Refresh { #[serde(default)] fetch: bool, #[serde(flatten)] creds: ingest::Creds }
async fn refresh(State(app): State<Shared>, Path(id): Path<String>, h: HeaderMap, Json(b): Json<Refresh>) -> std::result::Result<Response, AppError> {
    if app.cfg.online && b.creds.token.is_some() { return Err(AppError::denied("Private repositories cannot be opened online.")); }
    let j = if b.fetch { let i = id.clone(); let row = work(&app, move |a| a.repo_row(&i)).await?; ingest::fetch(&app, row, b.creds).await? } else { indexer::spawn(&app, &id)? };
    if app.cfg.online { visitors::settle(&j).await?;
        let mut l = visitors::list(&h); let at = app.repo_row(&id)?.indexed_at.unwrap_or(0); for k in l.iter_mut().filter(|k| k.id(&app) == id && matches!(k.from, visitors::From::Address(_))) { k.since = at; }
        return Ok(([(header::SET_COOKIE, visitors::cookie(&l, &h))], Json(json!({"job": format!("done.{id}")}))).into_response()); }
    Ok(Json(json!({"job": j.id})).into_response())
}
async fn job(State(app): State<Shared>, Path(id): Path<String>) -> Res {
    if let Some(repo) = id.strip_prefix("done.").filter(|_| app.cfg.online) { return Ok(Json(json!({"id": id, "kind": "import", "phase": "Done", "status": "done", "done": 0, "total": 0, "repo": repo, "error": null, "hint": null}))); }
    app.jobs.get(&id).map(|j| Json(json!(j.view()))).ok_or_else(|| AppError::missing("That task is no longer known.").hint("The server may have restarted. Refresh the repository."))
}
async fn cancel(State(app): State<Shared>, Path(id): Path<String>) -> Res {
    let j = app.jobs.get(&id).ok_or_else(|| AppError::missing("That task is no longer known."))?;
    j.cancel.store(true, Relaxed);
    Ok(Json(json!({"cancelling": true})))
}

// ---------- history ----------

#[derive(Deserialize, Default, Clone)]
#[serde(default)]
pub struct CommitFilter {
    pub q: String, pub author: String, pub hash: String, pub from: Option<i64>, pub to: Option<i64>,
    #[serde(rename = "ref")] pub rev: String, #[serde(rename = "type")] pub kind: String, pub path: String, pub person: String,
}
fn like(s: &str) -> String { format!("%{}%", s.replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_")) }

impl CommitFilter {
    pub fn run(&self, app: &App, id: &str, ix: &Index) -> Result<Vec<u32>> {
        let mut sql = "SELECT seq FROM commits WHERE repo=? AND seq IS NOT NULL".to_string();
        let mut p: Vec<Sql> = vec![id.to_string().into()];
        if !self.q.is_empty() { sql += " AND message LIKE ? ESCAPE '\\'"; p.push(like(&self.q).into()); }
        if !self.author.is_empty() { sql += " AND (an LIKE ? ESCAPE '\\' OR ae LIKE ? ESCAPE '\\')"; p.push(like(&self.author).into()); p.push(like(&self.author).into()); }
        if !self.hash.is_empty() {
            if self.hash.len() > 40 || !self.hash.chars().all(|c| c.is_ascii_hexdigit()) { return Err(AppError::bad("A commit hash contains only the characters 0–9 and a–f.")); }
            sql += " AND oid LIKE ?"; p.push(format!("{}%", self.hash.to_lowercase()).into());
        }
        if let Some(f) = self.from { sql += " AND at>=?"; p.push(f.into()); }
        if let Some(t) = self.to { sql += " AND at<=?"; p.push(t.into()); }
        let conv = ["feat", "fix", "docs", "refactor", "test", "chore", "perf", "build", "ci", "style"];
        match self.kind.as_str() {
            "" | "merge" | "regular" | "root" => {}
            k if conv.contains(&k) => { sql += " AND (message LIKE ? OR message LIKE ? OR message LIKE ?)"; for e in [":", "(", "!"] { p.push(format!("{k}{e}%").into()); } }
            _ => return Err(AppError::bad("Unknown commit type.")),
        }
        sql += " ORDER BY seq DESC";
        let reach = if self.rev.is_empty() { None } else { Some(ix.ancestors(ix.seq(gitops::resolve(&app.open_repo(id)?, &self.rev)?.id())?)) };
        let path = self.path.to_lowercase();
        let c = app.db.get()?;
        let v: Vec<u32> = c.prepare(&sql)?.query_map(rusqlite::params_from_iter(p), |r| r.get(0))?.collect::<rusqlite::Result<_>>()?;
        Ok(v.into_iter().filter(|&s| (s as usize) < ix.len()).filter(|&s| {
            let k = &ix.commits[s as usize];
            reach.as_ref().is_none_or(|r| r[s as usize]) && (self.person.is_empty() || ix.authors[k.author as usize].1 == self.person)
                && match self.kind.as_str() { "merge" => k.parent_count > 1, "regular" => k.parent_count == 1, "root" => k.parent_count == 0, _ => true }
                && (path.is_empty() || ix.events(s).iter().any(|e| ix.paths[e.path as usize].to_lowercase().contains(&path) || (e.old != NONE && ix.paths[e.old as usize].to_lowercase().contains(&path))))
        }).collect())
    }
}

pub fn commit_rows(app: &App, id: &str, ix: &Index, seqs: &[u32], full: bool) -> Result<Vec<Value>> {
    let c = app.db.get()?;
    let mut st = c.prepare("SELECT oid,parents,an,ae,at,atz,cn,ce,ct,ctz,message,files,adds,dels FROM commits WHERE repo=?1 AND seq=?2")?;
    seqs.iter().map(|&s| {
        let mut v = st.query_row(rusqlite::params![id, s], |r| {
            let m: String = r.get(10)?;
            let mut v = json!({"seq": s, "oid": r.get::<_, String>(0)?, "parents": r.get::<_, String>(1)?.split(' ').filter(|p| !p.is_empty()).collect::<Vec<_>>(),
                "author": r.get::<_, String>(2)?, "email": r.get::<_, String>(3)?, "time": r.get::<_, i64>(4)?, "date": exports::iso(r.get(4)?, r.get(5)?),
                "summary": m.lines().next().unwrap_or(""), "files": r.get::<_, Option<i64>>(11)?, "adds": r.get::<_, Option<i64>>(12)?, "dels": r.get::<_, Option<i64>>(13)?});
            if full {
                v["committer"] = json!(r.get::<_, String>(6)?); v["committer_email"] = json!(r.get::<_, String>(7)?); v["commit_time"] = json!(r.get::<_, i64>(8)?);
                v["commit_date"] = json!(exports::iso(r.get(8)?, r.get(9)?)); v["message"] = json!(m);
            }
            Ok(v)
        })?;
        v["merge"] = json!(ix.commits[s as usize].parent_count > 1);
        Ok(v)
    }).collect()
}

#[derive(Deserialize)]
struct Page { #[serde(default)] offset: usize, limit: Option<usize> }
impl Page { fn lim(&self, d: usize, max: usize) -> usize { self.limit.unwrap_or(d).clamp(1, max) } }

async fn commits(State(app): State<Shared>, Path(id): Path<String>, Query(f): Query<CommitFilter>, Query(p): Query<Page>) -> Res {
    work(&app, move |a| {
        let ix = a.index(&id)?;
        let all = f.run(a, &id, &ix)?;
        let page: Vec<u32> = all.iter().skip(p.offset).take(p.lim(100, 500)).copied().collect();
        Ok(Json(json!({"total": all.len(), "offset": p.offset, "commits": commit_rows(a, &id, &ix, &page, false)?})))
    }).await
}

#[derive(Deserialize)]
struct ParentQ { #[serde(default)] parent: usize }
async fn commit(State(app): State<Shared>, Path((id, rev)): Path<(String, String)>, Query(q): Query<ParentQ>) -> Res {
    work(&app, move |a| {
        let ix = a.index(&id)?;
        let repo = a.open_repo(&id)?;
        let c = gitops::resolve(&repo, &rev)?;
        let seq = ix.seq(c.id())?;
        let mut v = commit_rows(a, &id, &ix, &[seq], true)?.pop().unwrap();
        let parent = c.parent(q.parent).ok();
        if q.parent > 0 && parent.is_none() { return Err(AppError::bad("This commit does not have that parent.")); }
        let ch = gitops::diff_changes(&repo, parent.as_ref().map(|p| p.tree()).transpose()?.as_ref(), Some(&c.tree()?))?;
        v["diff"] = json!({"parent": parent.as_ref().map(|p| p.id().to_string()), "files": ch.len(), "adds": ch.iter().map(|c| c.adds).sum::<u32>(), "dels": ch.iter().map(|c| c.dels).sum::<u32>(),
            "changes": ch.into_iter().take(3000).collect::<Vec<_>>()});
        v["children"] = json!(ix.commits.iter().skip(seq as usize + 1).filter(|k| k.parents.contains(&seq)).map(|k| k.oid.to_string()).collect::<Vec<_>>());
        v["boundary"] = json!(c.parent_count() > 0 && c.parent(0).is_err());
        v["row"] = json!(ix.row(seq));
        let refs = gitops::refs(&repo)?;
        let (mut on, mut at) = (vec![], vec![]);
        for r in refs["refs"].as_array().into_iter().flatten().take(400) {
            let Some(&tip) = r["oid"].as_str().and_then(|o| Oid::from_str(o).ok()).and_then(|o| ix.by_oid.get(&o)) else { continue };
            if tip == seq { at.push(json!({"name": r["name"], "kind": r["kind"]})); }
            if r["kind"] != "tag" && tip >= seq && ix.ancestors(tip)[seq as usize] { on.push(json!({"name": r["name"], "kind": r["kind"]})); }
        }
        v["branches"] = json!(on);
        v["refs"] = json!(at);
        Ok(Json(v))
    }).await
}

#[derive(Deserialize)]
struct RevQ { #[serde(default, rename = "ref")] rev: String, #[serde(default)] mainline: bool }
/// Column-oriented so that long histories stay small on the wire. Oldest first.
async fn timeline(State(app): State<Shared>, Path(id): Path<String>, Query(q): Query<RevQ>) -> Res {
    work(&app, move |a| {
        let ix = a.index(&id)?;
        let seqs: Vec<u32> = if q.rev.is_empty() { (0..ix.len() as u32).collect() } else {
            let tip = ix.seq(gitops::resolve(&a.open_repo(&id)?, &q.rev)?.id())?;
            if q.mainline { let mut v = ix.first_parents(tip); v.reverse(); v } else { let r = ix.ancestors(tip); (0..=tip).filter(|&s| r[s as usize]).collect() }
        };
        let col = |f: &dyn Fn(u32) -> Value| seqs.iter().map(|&s| f(s)).collect::<Vec<_>>();
        let c = |s: u32| &ix.commits[s as usize];
        Ok(Json(json!({"seq": seqs, "oid": col(&|s| json!(c(s).oid.to_string())), "time": col(&|s| json!(c(s).at)), "adds": col(&|s| json!(c(s).adds)), "dels": col(&|s| json!(c(s).dels)),
            "files": col(&|s| json!(c(s).files)), "merge": col(&|s| json!((c(s).parent_count > 1) as u8)), "author": col(&|s| json!(c(s).author)), "lane": col(&|s| json!(ix.lanes[s as usize])), "parents": col(&|s| json!(c(s).parents)),
            "keys": ix.authors.iter().map(|a| &a.1).collect::<Vec<_>>(), "authors": ix.authors.iter().map(|a| &a.0).collect::<Vec<_>>()})))
    }).await
}

#[derive(Deserialize)]
struct At { commit: String, #[serde(default)] path: String, #[serde(default)] inline: bool }
async fn state(State(app): State<Shared>, Path(id): Path<String>, Query(q): Query<At>) -> Res {
    work(&app, move |a| { let ix = a.index(&id)?; let r = a.open_repo(&id)?; let c = gitops::resolve(&r, &q.commit)?; Ok(Json(gitops::state_at(&r, &ix, &c)?)) }).await
}

async fn graph(State(app): State<Shared>, Path(id): Path<String>, Query(p): Query<Page>) -> Res {
    work(&app, move |a| {
        let ix = a.index(&id)?;
        let n = ix.len();
        let (lo, hi) = (p.offset.min(n), (p.offset + p.lim(200, 1000)).min(n));
        let seqs: Vec<u32> = (lo..hi).map(|r| (n - 1 - r) as u32).collect();
        let rows: Vec<Value> = commit_rows(a, &id, &ix, &seqs, false)?.into_iter().zip(&seqs).map(|(mut c, &s)| { c["lane"] = json!(ix.lanes[s as usize]); c["row"] = json!(ix.row(s)); c }).collect();
        // Every line that crosses this window, including lines that start and end outside it.
        let edges: Vec<Value> = ix.edges.iter().filter(|e| (e.from as usize) < hi && e.to as usize >= lo)
            .map(|e| json!([e.from, ix.lanes[n - 1 - e.from as usize], e.to, ix.lanes[n - 1 - e.to as usize], e.via, e.first as u8])).collect();
        Ok(Json(json!({"total": n, "lanes": ix.lane_count, "offset": lo, "rows": rows, "edges": edges})))
    }).await
}
async fn graph_matches(State(app): State<Shared>, Path(id): Path<String>, Query(f): Query<CommitFilter>) -> Res {
    work(&app, move |a| { let ix = a.index(&id)?; Ok(Json(json!(f.run(a, &id, &ix)?.into_iter().map(|s| ix.row(s)).collect::<Vec<_>>()))) }).await
}
#[derive(Deserialize)]
struct Rel { commit: String, mode: String }
async fn relatives(State(app): State<Shared>, Path(id): Path<String>, Query(q): Query<Rel>) -> Res {
    work(&app, move |a| {
        let ix = a.index(&id)?;
        let s = ix.seq(gitops::resolve(&a.open_repo(&id)?, &q.commit)?.id())?;
        let seqs: Vec<u32> = match q.mode.as_str() {
            "ancestors" => ix.ancestors(s).iter().enumerate().filter(|x| *x.1).map(|x| x.0 as u32).collect(),
            "descendants" => ix.descendants(s).iter().enumerate().filter(|x| *x.1).map(|x| x.0 as u32).collect(),
            "branch" => ix.first_parents(s),
            _ => return Err(AppError::bad("Unknown highlight mode.")),
        };
        let mut rows: Vec<u32> = seqs.into_iter().map(|s| ix.row(s)).collect();
        rows.sort_unstable();
        Ok(Json(json!({"row": ix.row(s), "rows": rows})))
    }).await
}

async fn scene(State(app): State<Shared>, Path(id): Path<String>) -> Res { Ok(Json(work(&app, move |a| crate::scene::scene(a, &id)).await?)) }
#[derive(Deserialize)]
struct GroupQ { commits: Vec<String> }
/// Reads only. It is a POST because the list of commits can be longer than an address may be.
async fn group(State(app): State<Shared>, Path(id): Path<String>, Json(q): Json<GroupQ>) -> Res { Ok(Json(work(&app, move |a| crate::scene::group(a, &id, &q.commits)).await?)) }

// ---------- refs, files, blame ----------

async fn refs(State(app): State<Shared>, Path(id): Path<String>) -> Res {
    work(&app, move |a| {
        let r = a.open_repo(&id)?;
        let mut v = gitops::refs(&r)?;
        // Tell the page when Git has moved on since the last index.
        let tips: Vec<String> = indexer::tips(&r)?.iter().map(|o| o.to_string()).collect();
        let old: String = a.db.get()?.query_row("SELECT tips FROM repos WHERE id=?1", [&id], |r| r.get(0))?;
        v["stale"] = json!(serde_json::to_string(&tips)? != old);
        Ok(Json(v))
    }).await
}
async fn overview(State(app): State<Shared>, Path(id): Path<String>) -> Res { work(&app, move |a| Ok(Json(exports::overview(a, &id)?))).await }
async fn tree(State(app): State<Shared>, Path(id): Path<String>, Query(q): Query<At>) -> Res {
    work(&app, move |a| { let ix = a.index(&id)?; let r = a.open_repo(&id)?; let c = gitops::resolve(&r, &q.commit)?; Ok(Json(gitops::list_tree(&r, &ix, &c, q.path.trim_matches('/'))?)) }).await
}
async fn file(State(app): State<Shared>, Path(id): Path<String>, Query(q): Query<At>) -> Res {
    work(&app, move |a| { let r = a.open_repo(&id)?; let c = gitops::resolve(&r, &q.commit)?; Ok(Json(gitops::file_view(&r, &c, &q.path)?)) }).await
}
fn attachment(name: &str) -> String {
    let ascii: String = name.chars().map(|c| if c.is_ascii_graphic() && !matches!(c, '"' | '\\' | '%') || c == ' ' { c } else { '_' }).collect();
    let enc: String = name.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect();
    format!("attachment; filename=\"{ascii}\"; filename*=UTF-8''{enc}")
}
async fn raw(State(app): State<Shared>, Path(id): Path<String>, Query(q): Query<At>) -> Result<Response> {
    let name = q.path.rsplit('/').next().unwrap_or("file").to_string();
    let inline = q.inline;
    let (bytes, blob) = work(&app, move |a| { let r = a.open_repo(&id)?; let c = gitops::resolve(&r, &q.commit)?; let (b, _) = gitops::blob_at(&r, &c, &q.path)?; Ok((b.content().to_vec(), b.id().to_string())) }).await?;
    // Only well-known raster images may render in the page; everything else is always a download.
    let mime = gitops::image_mime(&bytes).filter(|_| inline);
    let mut r = Response::builder().header(header::CONTENT_TYPE, mime.unwrap_or("application/octet-stream")).header("x-git-blob", blob);
    if mime.is_none() { r = r.header(header::CONTENT_DISPOSITION, attachment(&name)); }
    r.body(Body::from(bytes)).map_err(AppError::internal)
}
async fn history(State(app): State<Shared>, Path(id): Path<String>, Query(q): Query<At>) -> Res {
    work(&app, move |a| {
        let ix = a.index(&id)?;
        let s = ix.seq(gitops::resolve(&a.open_repo(&id)?, &q.commit)?.id())?;
        let h = ix.file_history(&q.path, s);
        let total = h.len();
        let rows = commit_rows(a, &id, &ix, &h.iter().take(500).map(|x| x.0).collect::<Vec<_>>(), false)?;
        Ok(Json(json!({"path": q.path, "total": total, "versions": rows.into_iter().zip(h).map(|(mut c, (_, e))| {
            c["change"] = json!({"status": e.status, "path": ix.paths[e.path as usize], "old_path": (e.old != NONE).then(|| &ix.paths[e.old as usize]), "adds": e.adds, "dels": e.dels, "binary": e.bin}); c
        }).collect::<Vec<_>>()})))
    }).await
}
async fn blame(State(app): State<Shared>, Path(id): Path<String>, Query(q): Query<At>) -> Res {
    work(&app, move |a| { let r = a.open_repo(&id)?; let c = gitops::resolve(&r, &q.commit)?; Ok(Json(gitops::blame(&r, &c, &q.path)?)) }).await
}

// ---------- comparison ----------

#[derive(Deserialize)]
struct Cmp { from: String, to: String, old: Option<String>, new: Option<String> }
async fn compare(State(app): State<Shared>, Path(id): Path<String>, Query(q): Query<Cmp>) -> Res {
    work(&app, move |a| {
        let r = a.open_repo(&id)?;
        let (x, y) = (Side::parse(&r, &q.from)?, Side::parse(&r, &q.to)?);
        let ch = gitops::compare(&r, &x, &y)?;
        Ok(Json(json!({"from": x.label(), "to": y.label(), "files": ch.len(), "adds": ch.iter().map(|c| c.adds).sum::<u32>(), "dels": ch.iter().map(|c| c.dels).sum::<u32>(), "changes": ch.into_iter().take(5000).collect::<Vec<_>>()})))
    }).await
}
async fn compare_file(State(app): State<Shared>, Path(id): Path<String>, Query(q): Query<Cmp>) -> Res {
    work(&app, move |a| {
        if q.old.is_none() && q.new.is_none() { return Err(AppError::bad("Choose a file to compare.")); }
        let r = a.open_repo(&id)?;
        let (x, y) = (Side::parse(&r, &q.from)?, Side::parse(&r, &q.to)?);
        Ok(Json(gitops::file_diff(&r, &x, &y, q.old.as_deref(), q.new.as_deref())?))
    }).await
}

// ---------- deleted files, search ----------

#[derive(Deserialize)]
struct Del { #[serde(default)] q: String, #[serde(default)] scope: String, #[serde(flatten)] page: PageS }
#[derive(Deserialize)]
struct PageS { offset: Option<String>, limit: Option<String> }
async fn deleted(State(app): State<Shared>, Path(id): Path<String>, Query(q): Query<Del>) -> Res {
    work(&app, move |a| {
        let ix = a.index(&id)?;
        let r = a.open_repo(&id)?;
        let head = r.head().ok().and_then(|h| h.peel_to_commit().ok());
        let present = head.as_ref().map(|h| h.tree().map_err(Into::into).and_then(|t| gitops::tree_paths(&t))).transpose()?.unwrap_or_default();
        let reach = match (&head, q.scope.as_str()) { (Some(h), "head") => Some(ix.ancestors(ix.seq(h.id())?)), _ => None };
        let needle = q.q.to_lowercase();
        let all: Vec<_> = ix.deleted(&present, reach.as_deref().map(|v| &v[..])).into_iter().filter(|(_, e)| needle.is_empty() || ix.paths[e.path as usize].to_lowercase().contains(&needle)).collect();
        let num = |s: &Option<String>, d: usize| s.as_ref().and_then(|s| s.parse().ok()).unwrap_or(d);
        let page: Vec<_> = all.iter().skip(num(&q.page.offset, 0)).take(num(&q.page.limit, 100).clamp(1, 500)).collect();
        // Branches where the file still exists today.
        let refs = gitops::refs(&r)?;
        let mut trees: HashMap<Oid, (Vec<String>, git2::Tree)> = HashMap::new();
        for b in refs["refs"].as_array().into_iter().flatten().filter(|b| b["kind"] != "tag").take(60) {
            let Ok(o) = Oid::from_str(b["oid"].as_str().unwrap_or("")) else { continue };
            if let Ok(t) = r.find_commit(o).and_then(|c| c.tree()) { trees.entry(t.id()).or_insert_with(|| (vec![], t)).0.push(b["name"].as_str().unwrap_or("").into()); }
        }
        let rows = commit_rows(a, &id, &ix, &page.iter().map(|x| x.0).collect::<Vec<_>>(), false)?;
        let hr = head.as_ref().and_then(|h| ix.seq(h.id()).ok()).map(|s| ix.ancestors(s));
        let out: Vec<Value> = rows.into_iter().zip(&page).map(|(c, (s, e))| {
            let path = &ix.paths[e.path as usize];
            let last = r.find_commit(ix.commits[*s as usize].oid).ok().and_then(|c| c.parents().find_map(|p| p.tree().ok()?.get_path(std::path::Path::new(path)).ok().map(|t| (p.id(), t.id()))));
            let size = last.and_then(|(_, b)| r.odb().ok()?.read_header(b).ok()).map(|h| h.0);
            json!({"path": path, "deleted_by": c, "last_commit": last.map(|l| l.0.to_string()), "blob": last.map(|l| l.1.to_string()), "size": size, "lines": e.dels, "binary": e.bin,
                "siblings": ix.events(*s).iter().filter(|x| x.status == 'D').count() - 1, "on_head_history": hr.as_ref().map(|h| h[*s as usize]),
                "still_on": trees.values().filter(|(_, t)| t.get_path(std::path::Path::new(path)).is_ok()).flat_map(|(n, _)| n.clone()).collect::<Vec<_>>()})
        }).collect();
        Ok(Json(json!({"total": all.len(), "shallow": r.is_shallow(), "files": out})))
    }).await
}

#[derive(Deserialize)]
struct SearchQ { q: String }
async fn search(State(app): State<Shared>, Path(id): Path<String>, Query(q): Query<SearchQ>) -> Res {
    work(&app, move |a| {
        let t = q.q.trim().to_string();
        if t.is_empty() || t.len() > 200 { return Ok(Json(json!({"commits": [], "authors": [], "files": [], "deleted": [], "refs": []}))); }
        let ix = a.index(&id)?;
        let r = a.open_repo(&id)?;
        let low = t.to_lowercase();
        let hash = t.len() >= 4 && t.len() <= 40 && t.chars().all(|c| c.is_ascii_hexdigit());
        let mut seqs = if hash { CommitFilter { hash: t.clone(), ..Default::default() }.run(a, &id, &ix)? } else { vec![] };
        seqs.extend(CommitFilter { q: t.clone(), ..Default::default() }.run(a, &id, &ix)?);
        let total = seqs.len();
        seqs.truncate(8);
        let head = r.head().ok().and_then(|h| h.peel_to_tree().ok());
        let present = head.as_ref().map(gitops::tree_paths).transpose()?.unwrap_or_default();
        let gone: HashSet<u32> = ix.deleted(&present, None).iter().map(|x| x.1.path).collect();
        let mut hits: Vec<(usize, &String, u32)> = ix.paths.iter().enumerate().filter_map(|(i, p)| {
            let l = p.to_lowercase();
            let Some(at) = l.find(&low) else {
                // Letters in order but not next to each other: "idxrs" finds index.rs. Listed after exact hits, tighter ones first.
                if low.len() < 3 || low.contains(' ') { return None; }
                let (mut from, mut start, name) = (0, None, l.rfind('/').map_or(0, |i| i + 1));
                let base = if low.contains('/') { &l[..] } else { &l[name..] };
                for ch in low.chars() { let i = base[from..].find(ch)? + from; start.get_or_insert(i); from = i + ch.len_utf8(); }
                return Some((100_000 + (from - start.unwrap_or(0)) * 100 + p.len(), p, i as u32));
            };
            // File-name hits first, then shorter paths.
            Some((if at > l.rfind('/').unwrap_or(0) || !l.contains('/') { 0 } else { 1000 } + p.len(), p, i as u32))
        }).collect();
        hits.sort();
        let kind = |k: u8| hits.iter().filter(|h| match k { 0 => present.contains(h.1), 1 => gone.contains(&h.2), _ => !present.contains(h.1) && !gone.contains(&h.2) }).take(8).map(|h| h.1.clone()).collect::<Vec<_>>();
        let refs = gitops::refs(&r)?["refs"].as_array().cloned().unwrap_or_default().into_iter().filter(|x| x["name"].as_str().unwrap_or("").to_lowercase().contains(&low)).take(8).collect::<Vec<_>>();
        let authors = ix.authors.iter().filter(|x| x.0.to_lowercase().contains(&low) || x.1.to_lowercase().contains(&low)).take(6).map(|x| json!({"name": x.0, "email": x.1})).collect::<Vec<_>>();
        Ok(Json(json!({"commits": commit_rows(a, &id, &ix, &seqs, false)?, "commit_total": total, "authors": authors, "files": kind(0), "deleted": kind(1), "past": kind(2), "refs": refs})))
    }).await
}

// ---------- exports, recovery ----------

#[derive(Deserialize)]
struct ExpQ { a: Option<String>, b: Option<String> }
async fn export(State(app): State<Shared>, Path((id, file)): Path<(String, String)>, Query(f): Query<CommitFilter>, Query(q): Query<ExpQ>) -> Result<Response> {
    let f2 = file.clone();
    let (name, (body, mime)) = work(&app, move |a| Ok((a.repo_row(&id)?.name, exports::export(a, &id, &f2, &f, q.a.as_deref(), q.b.as_deref())?))).await?;
    Ok(([(header::CONTENT_TYPE, mime.to_string()), (header::CONTENT_DISPOSITION, attachment(&format!("{name}-{file}")))], body).into_response())
}
async fn plan(State(app): State<Shared>, Path(id): Path<String>, Json(b): Json<recovery::PlanReq>) -> Res { Ok(Json(json!(work(&app, move |a| recovery::plan(a, &id, b)).await?))) }
async fn execute(State(app): State<Shared>, Json(b): Json<recovery::ExecReq>) -> Res { Ok(Json(json!(work(&app, move |a| recovery::execute(a, b)).await?))) }
#[derive(Deserialize)]
struct LogQ { repo: Option<String> }
async fn recovery_log(State(app): State<Shared>, Query(q): Query<LogQ>) -> Res { Ok(Json(json!(work(&app, move |a| recovery::log(a, q.repo.as_deref())).await?))) }

/// Used by tests to check addresses without a network.
pub fn url_allowed(cfg: &crate::config::Config, u: &str) -> bool { netguard::check_url(cfg, u).is_ok() }

// ---------- insight ----------

async fn identities(State(app): State<Shared>, Path(id): Path<String>) -> Res { Ok(Json(work(&app, move |a| insight::identities(a, &id)).await?)) }
async fn set_identities(State(app): State<Shared>, Path(id): Path<String>, Json(b): Json<Vec<insight::Group>>) -> Res { Ok(Json(work(&app, move |a| insight::set_identities(a, &id, b)).await?)) }
async fn analytics(State(app): State<Shared>, Path(id): Path<String>, Query(q): Query<insight::Range>) -> Res { Ok(Json(work(&app, move |a| insight::analytics(a, &id, &q)).await?)) }
async fn lives(State(app): State<Shared>, Path(id): Path<String>, Query(q): Query<RevQ>) -> Res { Ok(Json(work(&app, move |a| insight::lives(a, &id, &q.rev)).await?)) }
async fn branches(State(app): State<Shared>, Path(id): Path<String>) -> Res { Ok(Json(work(&app, move |a| insight::branches(a, &id)).await?)) }
async fn impact(State(app): State<Shared>, Path(id): Path<String>, Query(q): Query<At>) -> Res { Ok(Json(work(&app, move |a| insight::impact(a, &id, &q.commit)).await?)) }
async fn lens(State(app): State<Shared>, Path(id): Path<String>, Query(q): Query<At>) -> Res { Ok(Json(work(&app, move |a| insight::lens(a, &id, &q.commit, &q.path)).await?)) }
#[derive(Deserialize)]
struct Arch { commit: String, base: Option<String> }
async fn architecture(State(app): State<Shared>, Path(id): Path<String>, Query(q): Query<Arch>) -> Res { Ok(Json(work(&app, move |a| insight::architecture(a, &id, &q.commit, q.base.as_deref())).await?)) }
async fn since(State(app): State<Shared>, Path(id): Path<String>, Query(q): Query<insight::Since>) -> Res { Ok(Json(work(&app, move |a| insight::since(a, &id, &q)).await?)) }
async fn health_of(State(app): State<Shared>, Path(id): Path<String>) -> Res { Ok(Json(work(&app, move |a| insight::health(a, &id)).await?)) }
async fn card(State(app): State<Shared>, Path(id): Path<String>) -> Res { Ok(Json(work(&app, move |a| insight::card(a, &id)).await?)) }
async fn saved(State(app): State<Shared>, Path(id): Path<String>) -> Res { Ok(Json(work(&app, move |a| insight::saved(a, &id)).await?)) }
async fn save(State(app): State<Shared>, Path(id): Path<String>, Json(b): Json<insight::Save>) -> Res { Ok(Json(work(&app, move |a| insight::save(a, &id, b)).await?)) }
async fn unsave(State(app): State<Shared>, Path((id, key)): Path<(String, String)>) -> Res { Ok(Json(work(&app, move |a| insight::unsave(a, &id, &key)).await?)) }
#[derive(Deserialize)]
struct Pair { a: String, b: String }
async fn pair(State(app): State<Shared>, Query(q): Query<Pair>) -> Res { Ok(Json(work(&app, move |a| insight::pair(a, &q.a, &q.b)).await?)) }
async fn storage(State(app): State<Shared>) -> Res { Ok(Json(work(&app, insight::storage).await?)) }
async fn clear_cache(State(app): State<Shared>) -> Res { Ok(Json(work(&app, insight::clear_cache).await?)) }
async fn reindex(State(app): State<Shared>, Path(id): Path<String>) -> Res { let i = id.clone(); work(&app, move |a| insight::reset_index(a, &i)).await?; let j = indexer::spawn(&app, &id)?; Ok(Json(json!({"job": j.id}))) }
