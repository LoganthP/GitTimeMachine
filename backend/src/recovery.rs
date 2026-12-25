//! Safe recovery: plan (dry run) -> confirm -> write -> verify -> log.
//!
//! Every destination is reached one folder at a time through directory handles that refuse symlinks, so a
//! path can never leave its root or pass through a link into `.git`. New files are published with an
//! atomic no-replace rename. The Git index, refs and HEAD are never written.
use crate::{db::now, error::{AppError, Result}, gitops, App};
use cap_fs_ext::{DirExt, FollowSymlinks, OpenOptionsFollowExt};
use cap_std::{ambient_authority, fs::{Dir, OpenOptions}};
use git2::{ObjectType, Oid};
use rusqlite::params;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{io::{Read, Write}, path::Path};

#[derive(Deserialize)]
pub struct ItemReq { pub commit: String, pub path: String, #[serde(default)] pub dest: Option<String> }
#[derive(Deserialize)]
pub struct PlanReq {
    pub items: Vec<ItemReq>,
    pub kind: Kind,
    #[serde(default)] pub folder: Option<String>,
    #[serde(default)] pub on_conflict: OnConflict,
}
#[derive(Deserialize, Serialize, Clone, Copy, PartialEq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Kind { Export, Directory, Worktree }
#[derive(Deserialize, Serialize, Clone, Copy, PartialEq, Default, Debug)]
#[serde(rename_all = "lowercase")]
pub enum OnConflict { #[default] Rename, Skip, Overwrite }

#[derive(Serialize, Clone, Debug)]
pub struct Item {
    pub path: String, pub commit: String, pub blob: String, pub size: u64, pub sha256: String, pub mode: String,
    pub lfs: bool, pub symlink: bool, pub binary: bool,
    /// Path relative to the destination root.
    pub target: String,
    pub exists: bool, pub identical: bool, pub uncommitted: bool,
    /// write | rename | skip | overwrite | blocked
    pub action: String,
    pub note: Option<String>,
    #[serde(skip)] existing_sha: Option<String>,
}
#[derive(Clone)]
pub struct StoredPlan { repo: String, kind: Kind, items: Vec<Item>, phrase: Option<String>, expires: i64 }
#[derive(Serialize)]
pub struct PlanView { pub id: String, pub kind: Kind, pub root: String, pub items: Vec<Item>, pub expires: i64, pub confirm_phrase: Option<String>, pub writes: usize, pub bytes: u64 }
#[derive(Deserialize)]
pub struct ExecReq { pub plan: String, #[serde(default)] pub confirm: bool, #[serde(default)] pub phrase: Option<String> }
#[derive(Serialize, Debug)]
pub struct Outcome { pub path: String, pub target: String, pub commit: String, pub action: String, pub outcome: String, pub detail: Option<String>, pub blob: String, pub sha256: String, pub verified: bool, pub backup: Option<String> }

/// Accepts only plain relative paths made of ordinary names.
pub fn check_path(p: &str) -> Result<Vec<&str>> {
    let no = |m: &str| Err(AppError::bad(format!("Unsafe path refused: {m}")).hint("Choose a plain relative folder or file name."));
    if p.is_empty() || p.len() > 1024 { return no("it is empty or too long."); }
    if p.starts_with('/') || p.contains('\\') || p.contains(':') { return no("absolute paths, drive letters and backslashes are not allowed."); }
    if p.chars().any(char::is_control) { return no("it contains control characters."); }
    let parts: Vec<&str> = p.split('/').collect();
    for c in &parts {
        if c.is_empty() || *c == "." || *c == ".." { return no("“.”, “..” and empty parts are not allowed."); }
        if c.len() > 240 { return no("a name in it is too long."); }
        let n = c.trim_end_matches(['.', ' ']).to_lowercase();
        if n == ".git" || n.starts_with("git~") { return no("Git's own files cannot be written."); }
    }
    Ok(parts)
}

fn is_link(d: &Dir, n: &str) -> Option<bool> { d.symlink_metadata(n).ok().map(|m| m.file_type().is_symlink()) }

/// Walks to the folder that will hold the file. Returns None when it does not exist and `create` is false.
fn parent_dir(root: &Dir, parts: &[&str], create: bool) -> Result<Option<Dir>> {
    let mut d = root.try_clone()?;
    for c in &parts[..parts.len() - 1] {
        match is_link(&d, c) {
            Some(true) => return Err(AppError::denied(format!("“{c}” is a symbolic link. Recovery does not write through links."))),
            None if !create => return Ok(None),
            None => { d.create_dir(c)?; }
            Some(false) => {}
        }
        d = d.open_dir_nofollow(c).map_err(|_| AppError::conflict(format!("“{c}” exists but is not a folder that can be opened.")))?;
    }
    Ok(Some(d))
}

fn read_file(d: &Dir, name: &str) -> Result<Vec<u8>> {
    let mut o = OpenOptions::new();
    o.read(true).follow(FollowSymlinks::No);
    let mut b = vec![];
    d.open_with(name, &o)?.read_to_end(&mut b)?;
    Ok(b)
}
fn sha(b: &[u8]) -> String { hex::encode(Sha256::digest(b)) }

fn alternative(target: &str, commit: &str, n: u32) -> String {
    let (dir, name) = target.rsplit_once('/').map(|(d, n)| (format!("{d}/"), n)).unwrap_or((String::new(), target));
    let (stem, ext) = match name.rfind('.') { Some(i) if i > 0 => name.split_at(i), _ => (name, "") };
    let n = if n > 1 { format!("-{n}") } else { String::new() };
    format!("{dir}{stem}.recovered-{}{n}{ext}", &commit[..8])
}

struct Look { exists: bool, blocked: Option<String>, sha: Option<String> }
fn look(root: Option<&Dir>, target: &str) -> Result<Look> {
    let parts = check_path(target)?;
    let none = Look { exists: false, blocked: None, sha: None };
    let Some(root) = root else { return Ok(none) };
    let d = match parent_dir(root, &parts, false) { Ok(Some(d)) => d, Ok(None) => return Ok(none), Err(e) => return Ok(Look { exists: false, blocked: Some(e.message), sha: None }) };
    let name = parts[parts.len() - 1];
    Ok(match d.symlink_metadata(name) {
        Err(_) => none,
        Ok(m) if m.file_type().is_symlink() => Look { exists: true, blocked: Some("A symbolic link with this name exists.".into()), sha: None },
        Ok(m) if m.is_dir() => Look { exists: true, blocked: Some("A folder with this name exists.".into()), sha: None },
        Ok(m) if m.len() > 1 << 30 => Look { exists: true, blocked: Some("The existing file is too large to back up safely.".into()), sha: None },
        Ok(_) => Look { exists: true, blocked: None, sha: Some(sha(&read_file(&d, name)?)) },
    })
}

fn slug(s: &str) -> String {
    let s: String = s.chars().map(|c| if c.is_alphanumeric() || c == '-' || c == '_' { c } else { '-' }).collect();
    let s = s.split('-').filter(|p| !p.is_empty()).collect::<Vec<_>>().join("-");
    if s.is_empty() { "repository".into() } else { s }
}

/// Dry run. Reads the source blobs and the destination, decides what would happen, writes nothing.
pub fn plan(app: &App, repo_id: &str, req: PlanReq) -> Result<PlanView> {
    if req.items.is_empty() { return Err(AppError::bad("Choose at least one file to recover.")); }
    if req.items.len() > 500 { return Err(AppError::bad("Recover at most 500 files at a time.")); }
    let row = app.repo_row(repo_id)?;
    let repo = app.open_repo(repo_id)?;
    let (root_label, folder, dir) = match req.kind {
        Kind::Worktree => {
            let w = worktree_access(app, &repo)?;
            (format!("{} (working files)", row.name), String::new(), Some(w))
        }
        k => {
            let folder = match k {
                Kind::Directory => { let f = req.folder.as_deref().unwrap_or("").trim().trim_end_matches('/').to_string(); check_path(&f)?; f }
                _ => format!("{}/{}", slug(&row.name), chrono::Local::now().format("%Y%m%d-%H%M%S")),
            };
            ("recovered".into(), format!("{folder}/"), Some(Dir::open_ambient_dir(&app.cfg.recovered_dir, ambient_authority())?))
        }
    };
    let (mut items, mut bytes, mut taken) = (vec![], 0u64, std::collections::HashSet::new());
    for r in &req.items {
        let c = gitops::resolve(&repo, &r.commit)?;
        let (b, mode) = gitops::blob_at(&repo, &c, &r.path)?;
        bytes += b.size() as u64;
        if bytes > app.cfg.max_recover_mb << 20 { return Err(AppError::bad(format!("The selection is larger than the {} MB recovery limit.", app.cfg.max_recover_mb)).hint("Recover fewer files, or raise GTM_MAX_RECOVER_MB.")); }
        let commit = c.id().to_string();
        let mut target = format!("{folder}{}", r.dest.as_deref().filter(|d| !d.is_empty()).unwrap_or(&r.path));
        let mut it = Item {
            path: r.path.clone(), blob: b.id().to_string(), size: b.size() as u64, sha256: sha(b.content()), mode: format!("{mode:o}"),
            lfs: gitops::is_lfs(b.content()), symlink: mode == 0o120000, binary: b.is_binary(),
            target: String::new(), exists: false, identical: false, uncommitted: false, action: "write".into(), note: None, existing_sha: None, commit: commit.clone(),
        };
        match look(dir.as_ref(), &target) {
            Err(e) => { it.action = "blocked".into(); it.note = Some(e.message); }
            Ok(l) => {
                it.exists = l.exists || taken.contains(&target);
                it.identical = l.sha.as_deref() == Some(&it.sha256);
                if req.kind == Kind::Worktree && l.exists {
                    it.uncommitted = repo.status_file(Path::new(&target)).map(|s| !s.is_empty() && !s.is_ignored()).unwrap_or(true);
                }
                it.existing_sha = l.sha;
                if l.blocked.is_some() && !l.exists { it.action = "blocked".into(); it.note = l.blocked; }
                else if it.identical { it.action = "skip".into(); it.note = Some("The existing file already has exactly this content.".into()); }
                else if it.exists {
                    match req.on_conflict {
                        OnConflict::Skip => { it.action = "skip".into(); it.note = Some("A file with this name exists and is kept.".into()); }
                        OnConflict::Overwrite if l.blocked.is_none() && !taken.contains(&target) => {
                            it.action = "overwrite".into();
                            it.note = Some(if it.uncommitted { "The existing file has uncommitted changes. It is backed up first." } else { "The existing file is backed up first." }.into());
                        }
                        _ => {
                            let free = (1..200).map(|n| alternative(&target, &commit, n)).find(|t| !taken.contains(t) && matches!(look(dir.as_ref(), t), Ok(Look { exists: false, blocked: None, .. })));
                            match free { Some(t) => { target = t; it.action = "rename".into(); it.note = Some("A file with this name exists, so a new name is used.".into()); } None => { it.action = "blocked".into(); it.note = Some("No free file name was found.".into()); } }
                        }
                    }
                }
            }
        }
        if it.symlink && it.action != "blocked" { it.note = Some("This was a symbolic link. Its target is saved as a plain text file, not as a link.".into()); }
        if it.lfs && it.action != "blocked" { it.note = Some("This is a Git LFS pointer. The large file itself is not stored in Git and is not recovered.".into()); }
        taken.insert(target.clone());
        it.target = target;
        items.push(it);
    }
    let id = crate::registry::random_id();
    let expires = now() + 900;
    let phrase = (req.kind == Kind::Worktree || items.iter().any(|i| i.action == "overwrite")).then(|| row.name.clone());
    let writes = items.iter().filter(|i| !matches!(i.action.as_str(), "skip" | "blocked")).count();
    let mut plans = app.plans.lock().unwrap();
    plans.retain(|_, p| p.expires > now());
    plans.insert(id.clone(), StoredPlan { repo: repo_id.into(), kind: req.kind, items: items.clone(), phrase: phrase.clone(), expires });
    Ok(PlanView { id, kind: req.kind, root: root_label, items, expires, confirm_phrase: phrase, writes, bytes })
}

fn worktree_access(app: &App, repo: &git2::Repository) -> Result<Dir> {
    let hint = "Set GTM_ALLOW_WORKTREE_RESTORE=true and GTM_REPOS_MODE=rw in .env, then restart. Exporting to the recovery folder always works.";
    if !app.cfg.allow_worktree_restore { return Err(AppError::denied("Restoring into working files is switched off.").hint(hint)); }
    let w = repo.workdir().ok_or_else(|| AppError::bad("This is a bare repository, so it has no working files.").hint("Export to the recovery folder instead."))?;
    if rustix::fs::access(w, rustix::fs::Access::WRITE_OK).is_err() { return Err(AppError::denied("The repository is mounted read-only.").hint(hint)); }
    Ok(Dir::open_ambient_dir(w, ambient_authority())?)
}

pub fn execute(app: &App, req: ExecReq) -> Result<Vec<Outcome>> {
    if !req.confirm { return Err(AppError::bad("Recovery needs an explicit confirmation.")); }
    let p = {
        let mut m = app.plans.lock().unwrap();
        let p = m.get(&req.plan).filter(|p| p.expires > now()).ok_or_else(|| AppError::conflict("This preview has expired or was already used.").hint("Create a new preview and confirm it."))?;
        if let Some(ph) = &p.phrase {
            if req.phrase.as_deref().map(str::trim) != Some(ph) { return Err(AppError::bad(format!("Type “{ph}” to confirm this change to existing files."))); }
        }
        m.remove(&req.plan).unwrap()
    };
    let row = app.repo_row(&p.repo)?;
    let repo = app.open_repo(&p.repo)?;
    let recovered = Dir::open_ambient_dir(&app.cfg.recovered_dir, ambient_authority())?;
    let root = if p.kind == Kind::Worktree { worktree_access(app, &repo)? } else { recovered.try_clone()? };
    let stamp = format!("{}-{}", chrono::Local::now().format("%Y%m%d-%H%M%S"), req.plan);
    let mut out = vec![];
    for it in &p.items {
        let mut o = Outcome { path: it.path.clone(), target: it.target.clone(), commit: it.commit.clone(), action: it.action.clone(), outcome: String::new(), detail: it.note.clone(), blob: it.blob.clone(), sha256: it.sha256.clone(), verified: false, backup: None };
        let db = app.db.get()?;
        let place = if p.kind == Kind::Worktree { format!("{}:{}", row.name, it.target) } else { format!("recovered/{}", it.target) };
        db.execute("INSERT INTO recovery_log(at,repo,repo_name,commit_oid,path,destination,kind,action,outcome,detail,blob,sha256,size) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,'pending','Completion unconfirmed. Check the destination before retrying.',?9,?10,?11)",
            params![now(), p.repo, row.name, it.commit, it.path, place, format!("{:?}", p.kind).to_lowercase(), it.action, it.blob, it.sha256, it.size])?;
        let log_id = db.last_insert_rowid();
        if it.action == "skip" || it.action == "blocked" { o.outcome = if it.action == "skip" { "skipped" } else { "blocked" }.into(); }
        else {
            match write_one(&repo, &root, &recovered, it, &format!("backups/{}/{stamp}", slug(&row.name)), &mut o.backup) {
                Ok(()) => { o.outcome = "recovered".into(); o.verified = true; }
                Err(e) => { o.outcome = "failed".into(); o.detail = Some(e.message); }
            }
        }
        tracing::info!(repo = %row.name, commit = %it.commit, path = %it.path, target = %place, outcome = %o.outcome, "recovery");
        db.execute("UPDATE recovery_log SET outcome=?1, detail=?2, backup=?3 WHERE id=?4",
            params![o.outcome, o.detail, o.backup, log_id]).map_err(|_| AppError::conflict("Recovery ran but the log could not be finalized. Check the destination before retrying."))?;
        out.push(o);
    }
    Ok(out)
}

fn write_one(repo: &git2::Repository, root: &Dir, recovered: &Dir, it: &Item, backups: &str, backup: &mut Option<String>) -> Result<()> {
    let blob = repo.find_blob(Oid::from_str(&it.blob)?)?;
    let parts = check_path(&it.target)?;
    let dir = parent_dir(root, &parts, true)?.ok_or_else(|| AppError::internal("no parent"))?;
    let name = parts[parts.len() - 1];
    let overwrite = it.action == "overwrite";
    if overwrite {
        let cur = read_file(&dir, name).map_err(|_| AppError::conflict("The existing file changed after the preview. Nothing was written."))?;
        if Some(sha(&cur)) != it.existing_sha { return Err(AppError::conflict("The existing file changed after the preview. Nothing was written.")); }
        let b = format!("{backups}/{}", it.target);
        let bp = check_path(&b)?;
        let bd = parent_dir(recovered, &bp, true)?.ok_or_else(|| AppError::internal("no parent"))?;
        publish(&bd, bp[bp.len() - 1], &cur, false, false)?;
        if read_file(&bd, bp[bp.len() - 1])? != cur { return Err(AppError::internal("backup check failed")); }
        *backup = Some(format!("recovered/{b}"));
        if read_file(&dir, name)? != cur { return Err(AppError::conflict("File changed during backup. Review the destination and preview again.")); }
    }
    publish(&dir, name, blob.content(), it.mode == "100755", overwrite)?;
    // Read back from disk and compare with both the checksum and Git's own object name.
    let back = read_file(&dir, name)?;
    if sha(&back) != it.sha256 || Oid::hash_object(ObjectType::Blob, &back)?.to_string() != it.blob {
        return Err(AppError::internal("checksum mismatch after write"));
    }
    Ok(())
}

/// Writes to a temporary file, syncs it, then moves it into place in one step.
fn publish(d: &Dir, name: &str, data: &[u8], exec: bool, replace: bool) -> Result<()> {
    use cap_std::fs::PermissionsExt;
    let tmp = format!(".gtm-{}.tmp", crate::registry::random_id());
    let r = (|| -> Result<()> {
        let mut f = d.open_with(&tmp, OpenOptions::new().write(true).create_new(true))?;
        f.write_all(data)?;
        if exec { let _ = f.set_permissions(cap_std::fs::Permissions::from_mode(0o755)); }
        f.sync_all()?;
        drop(f);
        if replace { d.rename(&tmp, d, name)?; return Ok(()); }
        let taken = || AppError::conflict("A file with this name appeared after the preview. Nothing was overwritten.");
        use rustix::io::Errno;
        match rustix::fs::renameat_with(d, tmp.as_str(), d, name, rustix::fs::RenameFlags::NOREPLACE) {
            Ok(()) => Ok(()),
            Err(Errno::EXIST) => Err(taken()),
            // Some Docker Desktop mounts lack no-replace rename. A hard link gives the same guarantee.
            Err(Errno::INVAL | Errno::NOSYS | Errno::OPNOTSUPP | Errno::PERM) => match d.hard_link(&tmp, d, name) {
                Ok(()) => Ok(d.remove_file(&tmp)?),
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => Err(taken()),
                Err(_) => {
                    // Last resort: exclusive create, which still never replaces a file.
                    let mut f = d.open_with(name, OpenOptions::new().write(true).create_new(true)).map_err(|e| if e.kind() == std::io::ErrorKind::AlreadyExists { taken() } else { e.into() })?;
                    f.write_all(data)?;
                    f.sync_all()?;
                    Ok(d.remove_file(&tmp)?)
                }
            },
            Err(e) => Err(AppError::internal(e)),
        }
    })();
    if r.is_err() { let _ = d.remove_file(&tmp); }
    r
}

pub fn log(app: &App, repo: Option<&str>) -> Result<Vec<serde_json::Value>> {
    let c = app.db.get()?;
    let mut st = c.prepare("SELECT * FROM recovery_log WHERE ?1 IS NULL OR repo=?1 ORDER BY id DESC LIMIT 5000")?;
    let v = st.query_map([repo], |r| Ok(serde_json::json!({
        "id": r.get::<_, i64>("id")?, "at": r.get::<_, i64>("at")?, "repo": r.get::<_, String>("repo_name")?, "commit": r.get::<_, String>("commit_oid")?,
        "path": r.get::<_, String>("path")?, "destination": r.get::<_, String>("destination")?, "kind": r.get::<_, String>("kind")?, "action": r.get::<_, String>("action")?,
        "outcome": r.get::<_, String>("outcome")?, "detail": r.get::<_, Option<String>>("detail")?, "blob": r.get::<_, Option<String>>("blob")?,
        "sha256": r.get::<_, Option<String>>("sha256")?, "size": r.get::<_, Option<i64>>("size")?, "backup": r.get::<_, Option<String>>("backup")?,
    })))?.collect::<rusqlite::Result<_>>()?;
    Ok(v)
}
