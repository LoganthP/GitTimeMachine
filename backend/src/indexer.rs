//! Reads commits and per-commit file changes from Git into SQLite.
//! Pass 1 stores commit metadata, pass 2 stores changed files. Both are incremental and cancellable:
//! an interrupted run resumes from the commits whose `files` column is still NULL.
use crate::{db::now, error::Result, gitops::{diff_checked, lost, Change}, index, jobs::{cancelled, Job}, App, Shared};
use git2::{Oid, Repository};
use rusqlite::params;
use std::{collections::{BinaryHeap, HashMap, HashSet}, cmp::Reverse, sync::{atomic::{AtomicUsize, Ordering::Relaxed}, mpsc, Arc}};

pub fn spawn(app: &Shared, repo_id: &str) -> Result<Arc<Job>> {
    if let Some(j) = app.jobs.for_repo(repo_id) { return Ok(j); }
    app.repo_row(repo_id)?;
    let job = app.jobs.start("index", Some(repo_id.into()));
    let (a, j, id) = (app.clone(), job.clone(), repo_id.to_string());
    tokio::task::spawn_blocking(move || { let r = run(&a, &id, &j); j.finish(r); });
    Ok(job)
}

pub fn run(app: &App, id: &str, job: &Job) -> Result<()> {
    let set = |s: &str, e: Option<String>| app.db.get().and_then(|c| Ok(c.execute("UPDATE repos SET status=?2, error=?3 WHERE id=?1", params![id, s, e])?));
    set("indexing", None)?;
    let t = std::time::Instant::now();
    let r = index_all(app, id, job);
    match &r {
        Ok(()) => { tracing::info!(repo = id, ms = t.elapsed().as_millis() as u64, "indexed"); }
        Err(e) if e.code == "cancelled" => { set("interrupted", None)?; }
        Err(e) => { set("failed", Some(e.message.clone()))?; }
    }
    r
}

/// Every commit a ref points at: branches, remote branches, tags and HEAD (also when detached).
pub fn tips(repo: &Repository) -> Result<Vec<Oid>> {
    let mut v = vec![];
    for r in repo.references()?.flatten() {
        let ok = r.is_branch() || r.is_remote() || r.is_tag();
        if ok { if let Ok(c) = r.peel_to_commit() { v.push(c.id()); } }
    }
    if let Ok(c) = repo.head().and_then(|h| h.peel_to_commit()) { v.push(c.id()); }
    v.sort(); v.dedup();
    Ok(v)
}

fn index_all(app: &App, id: &str, job: &Job) -> Result<()> {
    let row = app.repo_row(id)?;
    let repo = app.open_repo(id)?;
    let mut db = app.db.get()?;
    let new_tips = tips(&repo)?;

    // Pass 1: commits that are not stored yet. Lost commits end a line of history, they do not end the import.
    job.phase("Reading commits", 0);
    let known: Vec<(i64, Oid, Vec<Oid>)> = db.prepare("SELECT id, oid, parents FROM commits WHERE repo=?1")?
        .query_map([id], |r| Ok((r.get(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?)))?.collect::<rusqlite::Result<Vec<_>>>()?
        .into_iter().filter_map(|(i, o, p)| Some((i, Oid::from_str(&o).ok()?, p.split(' ').filter_map(|p| Oid::from_str(p).ok()).collect()))).collect();
    let mut seen: HashSet<Oid> = known.iter().map(|k| k.1).collect();
    let mut stack = new_tips.clone();
    // Parents that were absent before may exist now, after a deeper fetch or a repair. Their children are compared again.
    let (mut again, mut grafts) = (vec![], vec![]);
    for (i, oid, ps) in &known {
        // The edge of a shallow clone is stored without parents. It gets them when the clone is deepened.
        let grown: Vec<Oid> = if ps.is_empty() { repo.find_commit(*oid).map(|c| c.parent_ids().collect()).unwrap_or_default() } else { vec![] };
        if !grown.is_empty() { grafts.push((*i, grown.iter().map(|p| p.to_string()).collect::<Vec<_>>().join(" "))); }
        let ps = if grown.is_empty() { ps } else { &grown };
        let new: Vec<Oid> = ps.iter().filter(|p| !seen.contains(p) && repo.find_commit(**p).is_ok()).copied().collect(); if !new.is_empty() { again.push(*i); stack.extend(new); }
    }
    {
        let tx = db.transaction()?;
        {
            let mut ins = tx.prepare("INSERT OR IGNORE INTO commits(repo,oid,parents,an,ae,at,atz,cn,ce,ct,ctz,message) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)")?;
            for (i, p) in &grafts { tx.execute("UPDATE commits SET parents=?2 WHERE id=?1", params![i, p])?; }
            for i in &again { tx.execute("DELETE FROM changes WHERE commit_id=?1", [i])?; tx.execute("UPDATE commits SET files=NULL WHERE id=?1", [i])?; }
            while let Some(oid) = stack.pop() {
                if !seen.insert(oid) { continue; }
                if job.cancelled() { return Err(cancelled()); }
                let c = match repo.find_commit(oid) { Err(e) if lost(&e) => continue, r => r? };
                stack.extend(c.parent_ids());
                let (a, m) = (c.author(), c.committer());
                let s = |b: &[u8]| String::from_utf8_lossy(b).into_owned();
                let parents = c.parent_ids().map(|p| p.to_string()).collect::<Vec<_>>().join(" ");
                ins.execute(params![id, c.id().to_string(), parents, s(a.name_bytes()), s(a.email_bytes()), a.when().seconds(), a.when().offset_minutes(),
                    s(m.name_bytes()), s(m.email_bytes()), m.when().seconds(), m.when().offset_minutes(), s(c.message_bytes())])?;
                job.done.fetch_add(1, Relaxed);
            }
        }
        let t: Vec<String> = new_tips.iter().map(|o| o.to_string()).collect();
        tx.execute("UPDATE repos SET tips=?2 WHERE id=?1", params![id, serde_json::to_string(&t)?])?;
        tx.commit()?;
    }

    // Pass 2: changed files, on several threads, written in batches by this one.
    let todo: Vec<(i64, String)> = db.prepare("SELECT id, oid FROM commits WHERE repo=?1 AND files IS NULL ORDER BY id")?
        .query_map([id], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<rusqlite::Result<_>>()?;
    job.phase("Reading changed files", todo.len() as u64);
    let next = AtomicUsize::new(0);
    let workers = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(2).clamp(1, 6);
    std::thread::scope(|s| -> Result<()> {
        let (tx, rx) = mpsc::sync_channel::<Result<(i64, Vec<Change>, Option<String>)>>(256);
        for _ in 0..workers {
            let (tx, todo, next, id) = (tx.clone(), &todo, &next, &row.id);
            s.spawn(move || {
                let repo = match app.open_repo(id) { Ok(r) => r, Err(e) => { let _ = tx.send(Err(e)); return; } };
                loop {
                    let i = next.fetch_add(1, Relaxed);
                    if i >= todo.len() || job.cancelled() { return; }
                    let r = Oid::from_str(&todo[i].1).map_err(Into::into).and_then(|o| commit_changes(&repo, o)).map(|(c, d)| (todo[i].0, c, d));
                    if tx.send(r).is_err() { return; }
                }
            });
        }
        drop(tx);
        let mut batch = vec![];
        let mut flush = |batch: &mut Vec<(i64, Vec<Change>, Option<String>)>| -> Result<()> {
            let t = db.transaction()?;
            {
                let mut ins = t.prepare_cached("INSERT INTO changes VALUES(?1,?2,?3,?4,?5,?6,?7)")?;
                let mut up = t.prepare_cached("UPDATE commits SET files=?2, adds=?3, dels=?4 WHERE id=?1")?;
                let mut dmg = t.prepare_cached("INSERT OR REPLACE INTO damage VALUES(?1,?2)")?;
                for (cid, ch, d) in batch.drain(..) {
                    if let Some(d) = d { dmg.execute(params![cid, d])?; } else { t.prepare_cached("DELETE FROM damage WHERE commit_id=?1")?.execute([cid])?; }
                    for c in &ch { ins.execute(params![cid, c.path, c.old_path, c.status.to_string(), c.adds, c.dels, c.binary])?; }
                    up.execute(params![cid, ch.len(), ch.iter().map(|c| c.adds).sum::<u32>(), ch.iter().map(|c| c.dels).sum::<u32>()])?;
                }
            }
            t.commit()?;
            Ok(())
        };
        for r in rx {
            batch.push(r?);
            job.done.fetch_add(1, Relaxed);
            if batch.len() >= 400 { flush(&mut batch)?; }
        }
        flush(&mut batch)
    })?;
    if job.cancelled() { return Err(cancelled()); }

    job.phase("Ordering history", 0);
    renumber(&mut db, id, &new_tips)?;
    db.execute("UPDATE repos SET status='ready', error=NULL, indexed_at=?2, version=version+1 WHERE id=?1", params![id, now()])?;
    app.indexes.lock().unwrap().remove(id);
    drop(db);
    app.index(id)?;
    Ok(())
}

/// Assigns `seq`: parents always come before children, ties broken by commit date (oldest = 0).
/// Commits that no ref reaches any more are dropped from the index (not from Git).
fn renumber(db: &mut rusqlite::Connection, id: &str, tips: &[Oid]) -> Result<()> {
    let rows: Vec<(i64, String, String, i64)> = db.prepare("SELECT id, oid, parents, ct FROM commits WHERE repo=?1")?
        .query_map([id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?.collect::<rusqlite::Result<_>>()?;
    let pos: HashMap<&str, usize> = rows.iter().enumerate().map(|(i, r)| (r.1.as_str(), i)).collect();
    let parents: Vec<Vec<usize>> = rows.iter().map(|r| r.2.split(' ').filter_map(|p| pos.get(p).copied()).collect()).collect();
    let mut live = vec![false; rows.len()];
    let mut stack: Vec<usize> = tips.iter().filter_map(|t| pos.get(t.to_string().as_str()).copied()).collect();
    while let Some(i) = stack.pop() { if !std::mem::replace(&mut live[i], true) { stack.extend(&parents[i]); } }
    let mut kids = vec![vec![]; rows.len()];
    let mut need = vec![0; rows.len()];
    for i in (0..rows.len()).filter(|&i| live[i]) { need[i] = parents[i].len(); for &p in &parents[i] { kids[p].push(i); } }
    let mut heap: BinaryHeap<Reverse<(i64, &str, usize)>> = (0..rows.len()).filter(|&i| live[i] && need[i] == 0).map(|i| Reverse((rows[i].3, rows[i].1.as_str(), i))).collect();
    let tx = db.transaction()?;
    {
        let mut up = tx.prepare("UPDATE commits SET seq=?2 WHERE id=?1 AND seq IS NOT ?2")?;
        let mut del = tx.prepare("DELETE FROM commits WHERE id=?1")?;
        let mut n = 0i64;
        while let Some(Reverse((_, _, i))) = heap.pop() {
            up.execute(params![rows[i].0, n])?;
            n += 1;
            for &k in &kids[i] { need[k] -= 1; if need[k] == 0 { heap.push(Reverse((rows[k].3, rows[k].1.as_str(), k))); } }
        }
        for i in (0..rows.len()).filter(|&i| !live[i]) { del.execute([rows[i].0])?; }
    }
    tx.commit()?;
    Ok(())
}

/// Ordinary commit: diff against its parent. Merge: only files that differ from every parent
/// (what `git log -c` shows), so merged work is not counted twice.
/// The second value says what could not be read because objects are lost.
pub fn commit_changes(repo: &Repository, oid: Oid) -> Result<(Vec<Change>, Option<String>)> {
    match read_changes(repo, oid) {
        Ok((c, 0)) => Ok((c, None)),
        Ok((c, n)) => Ok((c, Some(format!("{n} {} could not be read", if n == 1 { "file" } else { "files" })))),
        Err(e) if e.code == "not_found" || e.code == "git_error" => Ok((vec![], Some("the folder listing could not be read".into()))),
        Err(e) => Err(e),
    }
}
fn read_changes(repo: &Repository, oid: Oid) -> Result<(Vec<Change>, usize)> {
    let c = repo.find_commit(oid)?;
    let tree = c.tree()?;
    // A shallow boundary commit names parents that are not present; treat it like a root.
    let parents: Vec<_> = c.parents().collect();
    let first = parents.first().map(|p| p.tree()).transpose()?;
    let (mut ch, bad) = diff_checked(repo, first.as_ref(), Some(&tree))?;
    for p in parents.iter().skip(1) {
        if ch.is_empty() { break; }
        let mut d = repo.diff_tree_to_tree(Some(&p.tree()?), Some(&tree), None)?;
        if let Err(e) = d.find_similar(None) { if !lost(&e) { return Err(e.into()); } }
        let other: HashSet<String> = d.deltas()
            .filter_map(|d| d.new_file().path_bytes().map(|b| String::from_utf8_lossy(b).into_owned())).collect();
        ch.retain(|c| other.contains(&c.path));
    }
    Ok((ch, bad))
}

impl App {
    pub fn index(&self, id: &str) -> Result<Arc<index::Index>> {
        let row = self.repo_row(id)?;
        if let Some(i) = self.indexes.lock().unwrap().get(id) { if i.version == row.version { return Ok(i.clone()); } }
        if row.version == 0 {
            return Err(crate::error::AppError::conflict("This repository has not been indexed yet.")
                .hint("Start indexing from the repository menu."));
        }
        let i = Arc::new(index::Index::load(&*self.db.get()?, id, row.version)?);
        let mut m = self.indexes.lock().unwrap();
        if m.len() >= 6 { let k = m.keys().find(|k| *k != id).cloned(); if let Some(k) = k { m.remove(&k); } }
        m.insert(id.into(), i.clone());
        Ok(i)
    }
}
