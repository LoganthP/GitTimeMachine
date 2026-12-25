//! The registry is the only place that turns an identifier into a filesystem path.
//! API callers never send a path to open; they send a key that discovery produced.
use crate::{db::now, error::{AppError, Result}, App};
use git2::{Repository, RepositoryOpenFlags as F};
use rand::Rng;
use rusqlite::{params, OptionalExtension, Row};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{ffi::OsStr, path::{Path, PathBuf}};

#[derive(Serialize, Clone, Debug)]
pub struct RepoRow {
    pub id: String, pub name: String, #[serde(skip)] pub path: String, pub source: String,
    pub origin: Option<String>, pub added_at: i64, pub opened_at: i64, pub indexed_at: Option<i64>,
    pub status: String, pub error: Option<String>, pub version: i64, pub location: String,
}

#[derive(Serialize)]
pub struct Found { pub key: String, pub name: String, pub location: String, pub bare: bool, pub registered: Option<String> }

pub fn random_id() -> String { hex::encode(rand::rng().random::<[u8; 12]>()) }
pub fn path_id(p: &Path) -> String { hex::encode(&Sha256::digest(p.as_os_str().as_encoded_bytes())[..8]) }

fn from_row(r: &Row) -> rusqlite::Result<RepoRow> {
    Ok(RepoRow {
        id: r.get("id")?, name: r.get("name")?, path: r.get("path")?, source: r.get("source")?, origin: r.get("origin")?,
        added_at: r.get("added_at")?, opened_at: r.get("opened_at")?, indexed_at: r.get("indexed_at")?,
        status: r.get("status")?, error: r.get("error")?, version: r.get("version")?, location: String::new(),
    })
}

impl App {
    fn roots(&self) -> Vec<(&'static str, PathBuf)> {
        [("repos", self.cfg.repos_dir.clone()), ("clones", self.cfg.clones_dir())]
            .into_iter().filter_map(|(n, p)| p.canonicalize().ok().map(|p| (n, p))).collect()
    }
    pub fn location(&self, p: &Path) -> String {
        for (n, r) in self.roots() {
            if let Ok(rel) = p.strip_prefix(&r) {
                let rel = rel.to_string_lossy();
                return if rel.is_empty() { n.into() } else { format!("{n}/{rel}") };
            }
        }
        "outside the configured folders".into()
    }
    fn contained(&self, p: &Path) -> bool {
        p.canonicalize().map(|c| self.roots().iter().any(|(_, r)| c.starts_with(r))).unwrap_or(false)
    }

    pub fn discover(&self) -> Result<Vec<Found>> {
        let mut out = vec![];
        for (_, root) in self.roots() { scan(&root, 0, &mut 0, &mut out); }
        let rows = self.repos()?;
        Ok(out.into_iter().map(|(p, bare)| Found {
            key: path_id(&p),
            name: p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| "repository".into()),
            location: self.location(&p), bare,
            registered: rows.iter().find(|r| Path::new(&r.path) == p).map(|r| r.id.clone()),
        }).collect())
    }

    pub fn register_key(&self, key: &str) -> Result<RepoRow> {
        let mut found = vec![];
        for (_, root) in self.roots() { scan(&root, 0, &mut 0, &mut found); }
        let (p, _) = found.into_iter().find(|(p, _)| path_id(p) == key)
            .ok_or_else(|| AppError::missing("That repository is no longer in the mounted folder.").hint("Rescan the folder and choose it again."))?;
        let source = if p.starts_with(self.cfg.clones_dir().canonicalize()?) { "managed" } else { "mounted" };
        self.register_path(&p, source, None, None)
    }

    /// `p` must come from discovery or from a folder this server just created.
    pub fn register_path(&self, p: &Path, source: &str, name: Option<&str>, origin: Option<&str>) -> Result<RepoRow> {
        let p = p.canonicalize()?;
        self.open_checked(&p)?;
        let id = path_id(&p);
        let name = name.map(str::to_string)
            .unwrap_or_else(|| p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| "repository".into()));
        self.db.get()?.execute(
            "INSERT INTO repos(id,name,path,source,origin,added_at,opened_at,status) VALUES(?1,?2,?3,?4,?5,?6,?6,'new')
             ON CONFLICT(id) DO UPDATE SET opened_at=excluded.opened_at",
            params![id, name, p.to_string_lossy(), source, origin, now()])?;
        self.repo_row(&id)
    }

    pub fn repos(&self) -> Result<Vec<RepoRow>> {
        let c = self.db.get()?;
        let mut st = c.prepare("SELECT * FROM repos ORDER BY opened_at DESC, name")?;
        let mut v = st.query_map([], from_row)?.collect::<rusqlite::Result<Vec<_>>>()?;
        for r in &mut v { r.location = self.location(Path::new(&r.path)); }
        Ok(v)
    }
    pub fn repo_row(&self, id: &str) -> Result<RepoRow> {
        let mut r = self.db.get()?.query_row("SELECT * FROM repos WHERE id=?1", [id], from_row).optional()?
            .ok_or_else(|| AppError::missing("This repository is not in the registry.").hint("Open the repository list and choose or import one."))?;
        r.location = self.location(Path::new(&r.path));
        Ok(r)
    }
    /// Forgets the repository and its index. Files on disk are never touched.
    pub fn unregister(&self, id: &str) -> Result<()> {
        if let Some(j) = self.jobs.for_repo(id) { j.cancel.store(true, std::sync::atomic::Ordering::Relaxed); }
        self.db.get()?.execute("DELETE FROM repos WHERE id=?1", [id])?;
        self.indexes.lock().unwrap().remove(id);
        Ok(())
    }

    pub fn open_repo(&self, id: &str) -> Result<Repository> { let r = self.repo_row(id)?; self.open_checked(Path::new(&r.path)) }

    /// Opens without searching parent folders, and refuses repositories whose metadata
    /// (gitdir file, core.worktree, alternates) points outside the configured folders.
    fn open_checked(&self, p: &Path) -> Result<Repository> {
        if !self.contained(p) {
            return Err(AppError::missing("The repository folder is missing or outside the configured folders.")
                .hint("Check that the folder is still mounted, then restart the container."));
        }
        let r = Repository::open_ext(p, F::NO_SEARCH, &[] as &[&OsStr])?;
        let mut parts = vec![r.path().to_path_buf(), r.commondir().to_path_buf()];
        if let Some(w) = r.workdir() { parts.push(w.to_path_buf()); }
        if let Ok(alt) = std::fs::read_to_string(r.commondir().join("objects/info/alternates")) {
            parts.extend(alt.lines().filter(|l| !l.is_empty() && !l.starts_with('#')).map(|l| r.commondir().join("objects").join(l)));
        }
        if parts.iter().any(|p| !self.contained(p)) {
            return Err(AppError::denied("This repository refers to Git data outside the mounted folder, so it was not opened.")
                .hint("If this is a linked worktree or a shared clone, import its main repository instead."));
        }
        Ok(r)
    }
}

/// Finds repositories up to four levels deep. Never follows symlinks, never descends into a repository.
fn scan(dir: &Path, depth: u32, seen: &mut u32, out: &mut Vec<(PathBuf, bool)>) {
    *seen += 1;
    if depth > 4 || *seen > 5000 || out.len() >= 500 { return; }
    if dir.join(".git").exists() { out.push((dir.into(), false)); return; }
    if dir.join("HEAD").is_file() && dir.join("objects").is_dir() && dir.join("refs").is_dir() { out.push((dir.into(), true)); return; }
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    let mut subs: Vec<_> = rd.flatten()
        .filter(|e| e.file_type().map(|t| t.is_dir()).unwrap_or(false))
        .filter(|e| { let n = e.file_name(); n != "node_modules" && n != "target" && n != "$RECYCLE.BIN" })
        .map(|e| e.path()).collect();
    subs.sort();
    for s in subs { scan(&s, depth + 1, seen, out); }
}
