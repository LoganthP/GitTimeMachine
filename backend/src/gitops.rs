//! Read-only Git operations. Nothing here writes to a repository.
use crate::{config::Config, error::{AppError, Result}, index::Index};
use git2::{Blob, Commit, Delta, Diff, DiffFindOptions, DiffLineType, DiffOptions, Oid, Patch, Repository, Tree};
use serde::Serialize;
use serde_json::{json, Value};
use std::{collections::HashSet, path::Path};

pub const WORKTREE: &str = "WORKTREE";
const MAX_TEXT: u64 = 2 * 1024 * 1024;
const MAX_DIFF: i64 = 5 * 1024 * 1024;

pub fn init_libgit2(cfg: &Config) {
    // Never read the host's git configuration. `autocrlf=input` keeps files checked out by
    // Git for Windows from looking modified on every line.
    let dir = cfg.data_dir.join("gitconfig");
    let _ = std::fs::create_dir_all(&dir);
    let _ = std::fs::write(dir.join(".gitconfig"), "[core]\n\tautocrlf = input\n\tfileMode = false\n");
    static ONCE: std::sync::Once = std::sync::Once::new();
    ONCE.call_once(|| unsafe {
        use git2::{opts, ConfigLevel::*};
        for l in [ProgramData, System, XDG] { let _ = opts::set_search_path(l, "/nonexistent"); }
        let _ = opts::set_search_path(Global, &dir);
        // Mounted repositories belong to another user. That is safe here because hooks, filters
        // and other configured commands are never executed.
        let _ = opts::set_verify_owner_validation(false);
        let _ = opts::set_server_connect_timeout_in_milliseconds(20_000);
        let _ = opts::set_server_timeout_in_milliseconds(120_000);
    });
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Change { pub path: String, pub old_path: Option<String>, pub status: char, pub adds: u32, pub dels: u32, pub binary: bool }

pub fn resolve<'r>(repo: &'r Repository, rev: &str) -> Result<Commit<'r>> {
    if rev.is_empty() || rev.len() > 250 || rev.starts_with('-') || rev.contains([':', '{', '\\', ' ']) || rev.chars().any(char::is_control) {
        return Err(AppError::bad("That is not a valid commit, branch or tag name."));
    }
    let o = repo.revparse_single(rev).map_err(|e| match e.code() {
        git2::ErrorCode::Ambiguous => e.into(),
        _ => AppError::missing(format!("No commit, branch or tag matches “{rev}”.")).hint("Check the spelling, or refresh the repository."),
    })?;
    Ok(o.peel_to_commit()?)
}

fn letter(d: Delta) -> char {
    match d { Delta::Added | Delta::Untracked => 'A', Delta::Deleted => 'D', Delta::Renamed => 'R', Delta::Copied => 'C', Delta::Typechange => 'T', _ => 'M' }
}
fn lossy(p: Option<&[u8]>) -> String { p.map(|b| String::from_utf8_lossy(b).into_owned()).unwrap_or_default() }

fn similar(d: &mut Diff, worktree: bool) -> Result<()> {
    let mut f = DiffFindOptions::new();
    f.renames(true).copies(true).rename_limit(400).for_untracked(worktree);
    // Renames are found by reading file contents. Where one is lost, the plain list of changes still holds.
    match d.find_similar(Some(&mut f)) { Err(e) if lost(&e) => Ok(()), r => Ok(r?) }
}

/// The object is absent or its data is damaged.
pub fn lost(e: &git2::Error) -> bool { use git2::ErrorClass::*; e.code() == git2::ErrorCode::NotFound || matches!(e.class(), Odb | Zlib | Object | Tree) }

/// Also returns how many files could not be read. Those are listed without line counts.
fn collect(d: &Diff) -> Result<(Vec<Change>, usize)> {
    let (mut out, mut bad) = (vec![], 0);
    for (i, delta) in d.deltas().enumerate() {
        if delta.status() == Delta::Unmodified { continue; }
        let patch = match Patch::from_diff(d, i) { Err(e) if lost(&e) => { bad += 1; None } r => r? };
        let binary = patch.is_none() || patch.as_ref().is_some_and(|p| p.delta().flags().is_binary());
        let (_, adds, dels) = patch.map(|p| p.line_stats()).transpose()?.unwrap_or((0, 0, 0));
        let status = letter(delta.status());
        let (old, new) = (lossy(delta.old_file().path_bytes()), lossy(delta.new_file().path_bytes()));
        out.push(Change {
            path: if status == 'D' { old.clone() } else { new },
            old_path: matches!(status, 'R' | 'C').then_some(old),
            status, adds: adds as u32, dels: dels as u32, binary,
        });
    }
    Ok((out, bad))
}

pub fn diff_changes(repo: &Repository, a: Option<&Tree>, b: Option<&Tree>) -> Result<Vec<Change>> { Ok(diff_checked(repo, a, b)?.0) }
pub fn diff_checked(repo: &Repository, a: Option<&Tree>, b: Option<&Tree>) -> Result<(Vec<Change>, usize)> {
    let mut o = DiffOptions::new();
    o.context_lines(0).max_size(MAX_DIFF).include_typechange(true);
    let mut d = repo.diff_tree_to_tree(a, b, Some(&mut o))?;
    similar(&mut d, false)?;
    collect(&d)
}

/// One side of a comparison: a commit's tree, or the files on disk.
pub enum Side<'r> { Commit(Commit<'r>), Worktree }
impl<'r> Side<'r> {
    pub fn parse(repo: &'r Repository, s: &str) -> Result<Side<'r>> {
        if s != WORKTREE { return Ok(Side::Commit(resolve(repo, s)?)); }
        if repo.is_bare() { return Err(AppError::bad("This is a bare repository, so it has no working files to compare.")); }
        Ok(Side::Worktree)
    }
    pub fn label(&self) -> Value {
        match self {
            Side::Worktree => json!({"kind": "worktree"}),
            Side::Commit(c) => json!({"kind": "commit", "oid": c.id().to_string(), "summary": c.summary().unwrap_or(""), "time": c.time().seconds(), "author": c.author().name().unwrap_or("")}),
        }
    }
}

fn side_diff<'r>(repo: &'r Repository, a: &Side, b: &Side, paths: &[&str], context: u32) -> Result<Diff<'r>> {
    let mut o = DiffOptions::new();
    o.context_lines(context).max_size(MAX_DIFF).include_typechange(true).ignore_submodules(true);
    if !paths.is_empty() { o.disable_pathspec_match(true); for p in paths { o.pathspec(p); } }
    let wt = matches!(a, Side::Worktree) || matches!(b, Side::Worktree);
    let mut d = match (a, b) {
        (Side::Commit(a), Side::Commit(b)) => repo.diff_tree_to_tree(Some(&a.tree()?), Some(&b.tree()?), Some(&mut o))?,
        (Side::Worktree, Side::Worktree) => return Err(AppError::bad("Choose a commit, branch or tag for at least one side.")),
        (Side::Commit(c), _) | (_, Side::Commit(c)) => {
            o.include_untracked(true).recurse_untracked_dirs(true).show_untracked_content(true).reverse(matches!(a, Side::Worktree));
            repo.diff_tree_to_workdir_with_index(Some(&c.tree()?), Some(&mut o))?
        }
    };
    similar(&mut d, wt)?;
    Ok(d)
}

pub fn compare(repo: &Repository, a: &Side, b: &Side) -> Result<Vec<Change>> {
    let d = side_diff(repo, a, b, &[], 0)?;
    let mut ch = collect(&d)?.0;
    if matches!(a, Side::Worktree) || matches!(b, Side::Worktree) {
        // Files that differ on disk only in line endings come back as "modified" with no changed lines.
        let mode: HashSet<String> = d.deltas().filter(|d| d.old_file().mode() != d.new_file().mode()).map(|d| lossy(d.new_file().path_bytes())).collect();
        ch.retain(|c| c.status != 'M' || c.binary || c.adds + c.dels > 0 || mode.contains(&c.path));
    }
    Ok(ch)
}

pub fn patch_text(repo: &Repository, a: &Side, b: &Side) -> Result<Vec<u8>> {
    let d = side_diff(repo, a, b, &[], 3)?;
    let mut out = vec![];
    d.print(git2::DiffFormat::Patch, |_, _, l| {
        if matches!(l.origin(), '+' | '-' | ' ') { out.push(l.origin() as u8); }
        out.extend_from_slice(l.content());
        true
    })?;
    Ok(out)
}

/// Lines are `[kind, old line, new line, text]`, kind being " ", "+" or "-".
fn patch_json(p: Option<Patch>, full: bool) -> Result<Value> {
    let Some(p) = p else { return Ok(json!({"binary": true, "lines": [], "adds": 0, "dels": 0, "complete": full})) };
    if p.delta().flags().is_binary() { return Ok(json!({"binary": true, "lines": [], "adds": 0, "dels": 0, "complete": full})); }
    let (_, adds, dels) = p.line_stats()?;
    let mut lines = vec![];
    for h in 0..p.num_hunks() {
        if h > 0 { lines.push(json!(["@", null, null, String::from_utf8_lossy(p.hunk(h)?.0.header()).trim_end()])); }
        for l in 0..p.num_lines_in_hunk(h)? {
            let l = p.line_in_hunk(h, l)?;
            let k = match l.origin_value() { DiffLineType::Context => " ", DiffLineType::Addition => "+", DiffLineType::Deletion => "-", _ => continue };
            let t = String::from_utf8_lossy(l.content());
            lines.push(json!([k, l.old_lineno(), l.new_lineno(), t.strip_suffix('\n').unwrap_or(&t)]));
        }
    }
    Ok(json!({"binary": false, "lines": lines, "adds": adds, "dels": dels, "complete": full}))
}

/// Full-context diff of one file, so the viewer can fold and unfold unchanged lines without asking again.
pub fn file_diff(repo: &Repository, a: &Side, b: &Side, old: Option<&str>, new: Option<&str>) -> Result<Value> {
    let meta = |s: &Side, p: Option<&str>| -> Result<Option<Value>> {
        let Some(p) = p else { return Ok(None) };
        Ok(match s {
            Side::Commit(c) => match blob_at(repo, c, p) { Ok((b, mode)) => Some(blob_meta(&b, p, mode)), Err(_) => None },
            Side::Worktree => Some(json!({"path": p, "worktree": true})),
        })
    };
    let (ma, mb) = (meta(a, old)?, meta(b, new)?);
    let mut v = if let (Side::Commit(ca), Side::Commit(cb)) = (a, b) {
        let ba = old.map(|p| blob_at(repo, ca, p)).transpose().unwrap_or(None).map(|x| x.0);
        let bb = new.map(|p| blob_at(repo, cb, p)).transpose().unwrap_or(None).map(|x| x.0);
        if ba.is_none() && bb.is_none() { return Err(AppError::missing("That file is not in either version.")); }
        let big = [&ba, &bb].iter().any(|b| b.as_ref().is_some_and(|b| b.size() as u64 > MAX_TEXT));
        let mut o = DiffOptions::new();
        o.context_lines(if big { 8 } else { 10_000_000 }).max_size(MAX_DIFF);
        let empty: &[u8] = b"";
        let p = match (&ba, &bb) {
            (Some(x), Some(y)) => Patch::from_blobs(x, old.map(Path::new), y, new.map(Path::new), Some(&mut o))?,
            (Some(x), None) => Patch::from_blob_and_buffer(x, old.map(Path::new), empty, None, Some(&mut o))?,
            (None, Some(y)) => Patch::from_buffers(empty, None, y.content(), new.map(Path::new), Some(&mut o))?,
            _ => unreachable!(),
        };
        let binary = [&ba, &bb].iter().any(|b| b.as_ref().is_some_and(|b| b.is_binary()));
        let same = matches!((&ba, &bb), (Some(x), Some(y)) if x.id() == y.id());
        let mut v = patch_json((!binary).then_some(p), !big)?;
        v["identical"] = json!(same);
        if same && !binary && !big {
            // No hunks when both sides match; show the text itself as unchanged lines.
            let t = String::from_utf8_lossy(ba.as_ref().unwrap().content()).into_owned();
            v["lines"] = t.lines().enumerate().map(|(i, l)| json!([" ", i + 1, i + 1, l])).collect();
        }
        v
    } else {
        let paths: Vec<&str> = [old, new].into_iter().flatten().collect();
        let d = side_diff(repo, a, b, &paths, 10_000_000)?;
        let want = new.or(old).unwrap_or("");
        let i = d.deltas().position(|x| lossy(x.new_file().path_bytes()) == want || lossy(x.old_file().path_bytes()) == want);
        match i {
            Some(i) => patch_json(Patch::from_diff(&d, i)?, true)?,
            None => json!({"binary": false, "lines": [], "adds": 0, "dels": 0, "complete": true, "identical": true}),
        }
    };
    v["old"] = json!(ma);
    v["new"] = json!(mb);
    Ok(v)
}

pub fn blob_at<'r>(repo: &'r Repository, c: &Commit, path: &str) -> Result<(Blob<'r>, i32)> {
    let e = c.tree()?.get_path(Path::new(path)).map_err(|_| AppError::missing(format!("“{path}” does not exist in commit {}.", &c.id().to_string()[..8])))?;
    if e.kind() != Some(git2::ObjectType::Blob) {
        return Err(AppError::bad(if e.filemode() == 0o160000 { "That entry is a submodule. Its files live in another repository." } else { "That path is a folder, not a file." }));
    }
    Ok((repo.find_blob(e.id())?, e.filemode()))
}

pub fn is_lfs(b: &[u8]) -> bool { b.len() < 1024 && b.starts_with(b"version https://git-lfs.github.com/spec/") }

pub fn image_mime(b: &[u8]) -> Option<&'static str> {
    if b.starts_with(b"\x89PNG\r\n") { Some("image/png") } else if b.starts_with(b"\xff\xd8\xff") { Some("image/jpeg") }
    else if b.starts_with(b"GIF8") { Some("image/gif") } else if b.len() > 12 && &b[..4] == b"RIFF" && &b[8..12] == b"WEBP" { Some("image/webp") } else { None }
}

fn blob_meta(b: &Blob, path: &str, mode: i32) -> Value {
    json!({"path": path, "oid": b.id().to_string(), "size": b.size(), "binary": b.is_binary(), "mode": format!("{mode:o}"),
        "symlink": mode == 0o120000, "lfs": is_lfs(b.content()), "image": image_mime(b.content())})
}

pub fn file_view(repo: &Repository, c: &Commit, path: &str) -> Result<Value> {
    use sha2::Digest;
    let (b, mode) = blob_at(repo, c, path)?;
    let mut v = blob_meta(&b, path, mode);
    v["commit"] = json!(c.id().to_string());
    v["sha256"] = json!(hex::encode(sha2::Sha256::digest(b.content())));
    if !b.is_binary() && b.size() as u64 <= MAX_TEXT { v["text"] = json!(String::from_utf8_lossy(b.content())); }
    v["too_large"] = json!(!b.is_binary() && b.size() as u64 > MAX_TEXT);
    Ok(v)
}

pub fn tree_paths(tree: &Tree) -> Result<HashSet<String>> {
    let mut s = HashSet::new();
    walk_tree(tree, |p, _, _| { s.insert(p); true })?;
    Ok(s)
}
fn walk_tree(tree: &Tree, mut f: impl FnMut(String, Oid, i32) -> bool) -> Result<()> {
    tree.walk(git2::TreeWalkMode::PreOrder, |dir, e| {
        if e.kind() == Some(git2::ObjectType::Tree) { return git2::TreeWalkResult::Ok; }
        if f(format!("{dir}{}", String::from_utf8_lossy(e.name_bytes())), e.id(), e.filemode()) { git2::TreeWalkResult::Ok } else { git2::TreeWalkResult::Abort }
    }).or_else(|e| if e.code() == git2::ErrorCode::User { Ok(()) } else { Err(e) })?;
    Ok(())
}

/// One folder of the tree at a commit, with the last commit that touched each entry.
pub fn list_tree(repo: &Repository, ix: &Index, c: &Commit, dir: &str) -> Result<Value> {
    let root = c.tree()?;
    let tree = if dir.is_empty() { root } else {
        root.get_path(Path::new(dir)).ok().and_then(|e| e.to_object(repo).ok()).and_then(|o| o.into_tree().ok())
            .ok_or_else(|| AppError::missing(format!("The folder “{dir}” does not exist in this commit.")))?
    };
    let odb = repo.odb()?;
    let prefix = if dir.is_empty() { String::new() } else { format!("{dir}/") };
    let seq = ix.seq(c.id())?;
    let mut want: HashSet<String> = tree.iter().map(|e| String::from_utf8_lossy(e.name_bytes()).into_owned()).collect();
    let mut last = std::collections::HashMap::new();
    let reach = ix.ancestors(seq);
    for s in (0..=seq).rev().filter(|&s| reach[s as usize]) {
        if want.is_empty() { break; }
        for e in ix.events(s) {
            if let Some(rest) = ix.paths[e.path as usize].strip_prefix(&prefix) {
                if let Some(n) = want.take(rest.split('/').next().unwrap_or("")) { last.insert(n, s); }
            }
        }
    }
    let mut out: Vec<(bool, String, Value)> = tree.iter().map(|e| {
        let name = String::from_utf8_lossy(e.name_bytes()).into_owned();
        let kind = match (e.kind(), e.filemode()) { (Some(git2::ObjectType::Tree), _) => "dir", (_, 0o160000) => "submodule", (_, 0o120000) => "symlink", _ => "file" };
        let size = (kind == "file").then(|| odb.read_header(e.id()).ok().map(|h| h.0)).flatten();
        let l = last.get(&name).map(|&s| { let c = &ix.commits[s as usize]; json!({"oid": c.oid.to_string(), "time": c.at, "author": ix.authors[c.author as usize].0}) });
        (kind != "dir", name.clone(), json!({"name": name, "path": format!("{prefix}{name}"), "kind": kind, "oid": e.id().to_string(), "size": size, "last": l}))
    }).collect();
    out.sort_by(|a, b| (a.0, a.1.to_lowercase()).cmp(&(b.0, b.1.to_lowercase())));
    let total = out.len();
    Ok(json!({"commit": c.id().to_string(), "dir": dir, "total": total, "entries": out.into_iter().take(5000).map(|x| x.2).collect::<Vec<_>>()}))
}

/// The whole repository as it stood at one commit: every file with its size, when it first appeared and
/// when it was last touched, plus files already deleted by then. Feeds the strata view.
pub fn state_at(repo: &Repository, ix: &Index, c: &Commit) -> Result<Value> {
    const MAX: usize = 4000;
    let seq = ix.seq(c.id())?;
    let reach = ix.ancestors(seq);
    let n = ix.paths.len();
    let (mut born, mut last, mut dead) = (vec![u32::MAX; n], vec![0u32; n], vec![u32::MAX; n]);
    for s in (0..=seq).filter(|&s| reach[s as usize]) {
        for e in ix.events(s) {
            let p = e.path as usize;
            if born[p] == u32::MAX { born[p] = if e.status == 'R' && e.old != crate::index::NONE { born[e.old as usize].min(s) } else { s }; }
            last[p] = s;
            dead[p] = if e.status == 'D' { s } else { u32::MAX };
        }
    }
    let odb = repo.odb()?;
    let mut sizes = ix.sizes.lock().unwrap();
    let (mut files, mut bytes) = (vec![], 0u64);
    walk_tree(&c.tree()?, |p, oid, mode| {
        let size = if mode == 0o160000 { 0 } else { *sizes.entry(oid).or_insert_with(|| odb.read_header(oid).map(|h| h.0 as u64).unwrap_or(0)) };
        bytes += size;
        let (b, l) = ix.path_ids.get(&p).map(|&i| (born[i as usize], last[i as usize])).unwrap_or((0, 0));
        if let Some(&i) = ix.path_ids.get(&p) { dead[i as usize] = u32::MAX; }
        files.push((p, size, if b == u32::MAX { 0 } else { b }, l));
        true
    })?;
    if sizes.len() > 400_000 { sizes.clear(); }
    let total = files.len();
    if total > MAX { files.sort_by_key(|f| std::cmp::Reverse(f.3)); files.truncate(MAX); }
    let mut fossils: Vec<(usize, u32)> = dead.iter().enumerate().filter(|(_, &d)| d != u32::MAX).map(|(i, &d)| (i, d)).collect();
    fossils.sort_by_key(|f| std::cmp::Reverse(f.1));
    let buried = fossils.len();
    fossils.truncate(400);
    Ok(json!({"commit": c.id().to_string(), "seq": seq, "total": total, "bytes": bytes, "buried": buried,
        "files": files.iter().map(|f| json!([f.0, f.1, f.2, f.3])).collect::<Vec<_>>(),
        "fossils": fossils.iter().map(|f| json!([ix.paths[f.0], ix.commits[f.1 as usize].oid.to_string(), born[f.0], f.1])).collect::<Vec<_>>()}))
}

pub fn blame(repo: &Repository, c: &Commit, path: &str) -> Result<Value> {
    let (b, _) = blob_at(repo, c, path)?;
    if b.is_binary() { return Err(AppError::bad("This is a binary file, so it has no lines to trace.")); }
    if b.size() as u64 > MAX_TEXT { return Err(AppError::bad("This file is larger than 2 MB. Line origins are limited to smaller files.")); }
    let mut o = git2::BlameOptions::new();
    o.newest_commit(c.id());
    let bl = repo.blame_file(Path::new(path), Some(&mut o))?;
    let mut commits = serde_json::Map::new();
    let mut hunks = vec![];
    for h in bl.iter() {
        let id = h.final_commit_id().to_string();
        if !commits.contains_key(&id) {
            if let Ok(k) = repo.find_commit(h.final_commit_id()) {
                let a = k.author();
                commits.insert(id.clone(), json!({"author": String::from_utf8_lossy(a.name_bytes()), "email": String::from_utf8_lossy(a.email_bytes()), "time": a.when().seconds(),
                    "summary": k.summary().unwrap_or(""), "previous": k.parent_id(0).ok().filter(|p| repo.find_commit(*p).is_ok()).map(|p| p.to_string())}));
            }
        }
        hunks.push(json!({"start": h.final_start_line(), "lines": h.lines_in_hunk(), "commit": id,
            "orig_path": h.path().map(|p| p.to_string_lossy()), "orig_start": h.orig_start_line(), "boundary": h.is_boundary()}));
    }
    Ok(json!({"commit": c.id().to_string(), "path": path, "text": String::from_utf8_lossy(b.content()), "hunks": hunks, "commits": commits}))
}

#[derive(Serialize)]
pub struct RefInfo { pub name: String, pub kind: &'static str, pub oid: String, pub head: bool, pub time: i64, pub summary: String, pub message: Option<String> }

pub fn refs(repo: &Repository) -> Result<Value> {
    let head = repo.head().ok();
    let head_name = head.as_ref().filter(|h| h.is_branch()).map(|h| lossy(Some(h.shorthand_bytes())));
    let mut out = vec![];
    for r in repo.references()?.flatten() {
        let kind = if r.is_branch() { "branch" } else if r.is_remote() { "remote" } else if r.is_tag() { "tag" } else { continue };
        let name = lossy(Some(r.shorthand_bytes()));
        if kind == "remote" && name.ends_with("/HEAD") { continue; }
        let Ok(c) = r.peel_to_commit() else { continue };
        out.push(RefInfo {
            head: kind == "branch" && head_name.as_deref() == Some(&name), oid: c.id().to_string(), time: c.time().seconds(),
            summary: c.summary().unwrap_or("").into(),
            message: if kind == "tag" { r.peel_to_tag().ok().and_then(|t| t.message().map(|m| m.trim().to_string())) } else { None }, name, kind,
        });
    }
    out.sort_by(|a, b| (b.head, b.time, &a.name).cmp(&(a.head, a.time, &b.name)));
    let submodules = repo.head().ok().and_then(|h| h.peel_to_tree().ok()).and_then(|t| t.get_path(Path::new(".gitmodules")).ok()).is_some();
    Ok(json!({
        "head": head.as_ref().and_then(|h| h.peel_to_commit().ok()).map(|c| c.id().to_string()),
        "head_branch": head_name, "detached": repo.head_detached().unwrap_or(false),
        "bare": repo.is_bare(), "shallow": repo.is_shallow(), "submodules": submodules, "refs": out,
    }))
}
