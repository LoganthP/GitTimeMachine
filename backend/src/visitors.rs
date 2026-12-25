//! The app on a host without a lasting disk, such as Vercel, where any number of copies of this server come and go.
//! Nothing here can be relied on to stay, so each visitor's browser carries the list of their repositories in a cookie.
//! A copy that is asked for a repository it does not have fetches it again first. The same address always gets the same
//! folder and so the same id, on every copy. Visitors see only their own list.
use crate::{error::{AppError, Result}, indexer, ingest, jobs::Job, netguard, registry::{path_id, RepoRow}, App, Shared};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use sha2::{Digest, Sha256};
use std::{collections::HashMap, path::PathBuf, sync::{Arc, Mutex}};

const MOST: usize = 10;
const DISK: u64 = 320 << 20;

pub struct Arrivals(Mutex<HashMap<String, Arc<tokio::sync::Mutex<()>>>>, tokio::sync::Semaphore);
impl Default for Arrivals { fn default() -> Self { Arrivals(Default::default(), tokio::sync::Semaphore::new(2)) } }

#[derive(Clone, PartialEq)]
pub enum From { Address(String), File(String) }
#[derive(Clone)]
pub struct Kept { pub from: From, pub name: String, pub since: i64 }

pub fn digest(b: &[u8]) -> String { hex::encode(&Sha256::digest(b)[..8]) }

impl Kept {
    pub fn folder(&self, app: &App) -> PathBuf {
        let key = match &self.from { From::Address(u) => digest(u.as_bytes()), From::File(h) => h.clone() };
        let root = app.cfg.clones_dir(); root.canonicalize().unwrap_or(root).join(format!("{}-{key}", self.name))
    }
    pub fn id(&self, app: &App) -> String { path_id(&self.folder(app)) }
    fn row(&self, app: &App) -> RepoRow {
        let (p, now) = (self.folder(app), crate::db::now());
        let (source, origin) = match &self.from { From::Address(u) => ("cloned", Some(u.clone())), From::File(_) => ("bundle", None) };
        RepoRow { id: path_id(&p), name: self.name.clone(), location: app.location(&p), path: p.to_string_lossy().into_owned(), source: source.into(), origin, added_at: now, opened_at: now, indexed_at: Some(now), status: "ready".into(), error: None, version: 1 }
    }
}

/// Reads the visitor's list. A cookie can say anything, so names and digests are checked and addresses are checked again before use.
pub fn list(h: &HeaderMap) -> Vec<Kept> {
    let all = h.get_all(header::COOKIE).iter().filter_map(|v| v.to_str().ok()).flat_map(|v| v.split(';')).find_map(|c| c.trim().strip_prefix("gtm_repos=")).unwrap_or("");
    all.split('.').take(MOST).filter_map(|e| {
        let s = String::from_utf8(hex::decode(e).ok()?).ok()?; let mut p = s.split('\n'); let (kind, key, name, since) = (p.next()?, p.next()?, p.next()?, p.next()?.parse().ok()?);
        if name.is_empty() || name.len() > 200 || name.starts_with('.') || !name.chars().all(|c| c.is_alphanumeric() || "-_. ".contains(c)) { return None; }
        let from = match kind { "a" if key.len() < 400 => From::Address(key.into()), "f" if key.len() == 16 && key.bytes().all(|b| b.is_ascii_hexdigit()) => From::File(key.into()), _ => return None };
        Some(Kept { from, name: name.into(), since })
    }).collect()
}
pub fn cookie(list: &[Kept], h: &HeaderMap) -> HeaderValue {
    let all: Vec<String> = list.iter().map(|k| { let (t, key) = match &k.from { From::Address(u) => ("a", u), From::File(d) => ("f", d) }; hex::encode(format!("{t}\n{key}\n{}\n{}", k.name, k.since)) }).collect();
    let secure = if h.get("x-forwarded-proto").is_some_and(|p| p == "https") { "; Secure" } else { "" };
    HeaderValue::from_str(&format!("gtm_repos={}; Path=/api; Max-Age=31536000; HttpOnly; SameSite=Lax{secure}", all.join("."))).unwrap_or_else(|_| HeaderValue::from_static(""))
}
/// Puts a repository at the top of the list.
pub fn with(mut list: Vec<Kept>, k: Kept) -> Result<Vec<Kept>> {
    list.retain(|x| x.from != k.from);
    if list.len() >= MOST { return Err(AppError::bad(format!("This online version remembers up to {MOST} repositories for you.")).hint("Remove one from the list first.")); }
    list.insert(0, k);
    if cookie(&list, &HeaderMap::new()).len() > 3900 { return Err(AppError::bad("Your list has no room for another repository.").hint("Remove one from the list first.")); }
    Ok(list)
}

/// The sample, and the repositories that were put into the image for everyone.
pub fn shared(app: &App, id: &str) -> bool { app.cfg.data_dir.join("shared").join(id).exists() || app.repo_row(id).is_ok_and(|r| r.source == "sample") }

pub fn repos(app: &App, h: &HeaderMap) -> Result<Vec<RepoRow>> {
    let have = app.repos()?;
    let mut v: Vec<RepoRow> = list(h).iter().map(|k| { let r = k.row(app); have.iter().find(|x| x.id == r.id && x.version > 0).cloned().unwrap_or(r) }).collect();
    for r in &mut v { r.location = r.origin.clone().unwrap_or_else(|| "kept in this browser".into()); }
    v.extend(have.into_iter().filter(|r| shared(app, &r.id) && !v.iter().any(|x| x.id == r.id)).collect::<Vec<_>>()); Ok(v)
}

/// Waits for a task and hands on its error.
pub async fn settle(j: &Job) -> Result<()> {
    while j.running() { tokio::time::sleep(std::time::Duration::from_millis(40)).await; }
    let v = serde_json::json!(j.view());
    if v["status"] == "done" { return Ok(()); }
    let mut e = AppError::bad(v["error"].as_str().unwrap_or("This was stopped before it finished.")); e.hint = v["hint"].as_str().map(str::to_string); Err(e)
}
pub fn here(app: &App, id: &str) -> bool { app.repo_row(id).is_ok_and(|r| r.version > 0) }

/// Checks an address and gives the repository its lasting name.
pub fn address(app: &App, url: &str) -> Result<Kept> {
    let r = netguard::check_url(&app.cfg, url)?;
    let name: String = r.name.chars().filter(|c| c.is_alphanumeric() || "-_.".contains(*c)).take(80).collect();
    let name = name.trim_start_matches('.').to_string();
    Ok(Kept { name: if name.is_empty() { "repository".into() } else { name }, from: From::Address(r.url.to_string()), since: 0 })
}

/// Whether this copy has the repository, and at least as new as the visitor last saw it.
pub fn ready(app: &App, k: &Kept) -> bool { app.repo_row(&k.id(app)).is_ok_and(|r| r.version > 0 && r.indexed_at.unwrap_or(0) >= k.since) }

/// Makes sure that this copy of the server has the repository, however often and by how many requests it is asked at once.
pub async fn ensure(app: &Shared, k: &Kept) -> Result<()> {
    let id = k.id(app); if ready(app, k) { return Ok(()); }
    let gate = app.arrivals.0.lock().unwrap().entry(id.clone()).or_default().clone(); let _one = gate.lock().await;
    if ready(app, k) { return Ok(()); }
    let From::Address(u) = &k.from else { return Err(AppError::new(StatusCode::CONFLICT, "send_again", "This copy of the server does not have the file yet.").hint("Open the page in the browser you uploaded the file with, or upload it again.")); };
    // The cookie came from outside. The address goes through the same checks as one that is typed in.
    let k = address(app, u)?; if k.id(app) != id { return Err(AppError::bad("This repository is not in your list any more.")); }
    let _few = app.arrivals.1.acquire().await.map_err(AppError::internal)?;
    if here(app, &id) { return settle(&*ingest::fetch(app, app.repo_row(&id)?, Default::default()).await?).await; }
    room(app, &id)?;
    let folder = k.folder(app); let _ = std::fs::remove_dir_all(&folder);
    settle(&*ingest::clone_to(app, u, Default::default(), Some(folder)).await?).await
}
/// Takes in a file that the visitor sent.
pub async fn file(app: &Shared, path: PathBuf, name: &str) -> Result<Kept> {
    let (a, p, n) = (app.clone(), path, name.to_string());
    let k = tokio::task::spawn_blocking(move || -> Result<Kept> {
        let mut h = Sha256::new(); std::io::copy(&mut std::fs::File::open(&p)?, &mut h)?; let k = Kept { from: From::File(hex::encode(&h.finalize()[..8])), name: ingest::safe_name(&n), since: 0 };
        if here(&a, &k.id(&a)) { return Ok(k); }
        room(&a, "")?; let folder = k.folder(&a); let _ = std::fs::remove_dir_all(&folder); ingest::upload_to(&a, &p, &n, Some(folder))?; Ok(k)
    }).await??;
    let id = k.id(app); if !here(app, &id) { settle(&*indexer::spawn(app, &id)?).await?; }
    Ok(k)
}

fn size(p: &std::path::Path) -> u64 { std::fs::read_dir(p).map(|d| d.flatten().map(|e| match e.metadata() { Ok(m) if m.is_dir() => size(&e.path()), Ok(m) => m.len(), _ => 0 }).sum()).unwrap_or(0) }
/// Pieces of uploads that were never finished do not stay, and unfinished ones cannot fill the disk.
pub fn sweep(app: &App) -> Result<()> {
    let d = app.cfg.tmp_dir();
    for e in std::fs::read_dir(&d)?.flatten() {
        let old = e.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).is_some_and(|t| t.as_secs() > 600);
        if old && e.file_name().to_string_lossy().starts_with("parts-") { let _ = std::fs::remove_dir_all(e.path()); }
    }
    if size(&d) > 200 << 20 { return Err(AppError::new(StatusCode::SERVICE_UNAVAILABLE, "busy", "Too many files are being uploaded right now.").hint("Try again in a few minutes.")); }
    Ok(())
}
/// The disk of a copy is small. Repositories nobody has opened for longest make room; they come back when they are asked for.
fn room(app: &App, but: &str) -> Result<()> {
    let mut used = size(&app.cfg.data_dir);
    for r in app.repos()?.into_iter().rev().filter(|r| !shared(app, &r.id) && r.id != but) {
        if used < DISK.saturating_sub(app.cfg.max_clone_mb << 20) { break; }
        if app.jobs.for_repo(&r.id).is_some() { continue; }
        let p = PathBuf::from(&r.path); used = used.saturating_sub(size(&p)); app.unregister(&r.id)?;
        if p.starts_with(app.cfg.clones_dir().canonicalize()?) { let _ = std::fs::remove_dir_all(&p); }
    }
    Ok(())
}
