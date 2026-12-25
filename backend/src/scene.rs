//! The whole commit graph in columns for the 3D view, and what a group of commits has in common.
use crate::{api::commit_rows, error::{AppError, Result}, gitops, index::Index, App};
use git2::Oid;
use serde_json::{json, Value};
use std::{cmp::Reverse, collections::{BinaryHeap, BTreeMap, HashMap, HashSet}};

/// The branch name a merge message gives, if it gives one. Git itself does not record it.
pub fn merged_name(msg: &str) -> Option<String> {
    let m = msg.strip_prefix("Merge ")?;
    let name = if m.contains('\'') { m.split('\'').nth(1) } else { m.split(" from ").nth(1).or_else(|| m.strip_prefix("branch ")).and_then(|x| x.split_whitespace().next()) };
    name.map(str::to_string).filter(|n| !n.is_empty() && n.len() < 200)
}

struct Line { name: Option<String>, given: &'static str, tip: u32, first: u32, fork: Option<u32>, join: Option<u32>, n: u32 }

/// Gives every commit to exactly one line. A line follows first parents, starting at a branch, a tag or the
/// second parent of a merge, until it meets a commit that already belongs to another line.
fn lines(ix: &Index, tips: &[(u32, String, &'static str)], merge_msg: impl Fn(u32) -> String) -> (Vec<u32>, Vec<Line>) {
    let (mut of, mut out) = (vec![u32::MAX; ix.len()], Vec::<Line>::new());
    let mut claim = |tip: u32, name: Option<String>, given: &'static str, out: &mut Vec<Line>| {
        if of[tip as usize] != u32::MAX { return; }
        let (id, mut s, mut n) = (out.len() as u32, tip, 0);
        let (first, fork) = loop {
            of[s as usize] = id; n += 1;
            match ix.commits[s as usize].parents.first() { None => break (s, None), Some(&p) if of[p as usize] != u32::MAX => break (s, Some(p)), Some(&p) => s = p }
        };
        out.push(Line { name, given, tip, first, fork, join: None, n });
    };
    for (t, n, g) in tips { claim(*t, Some(n.clone()), g, &mut out); }
    for s in (0..ix.len() as u32).rev() {
        for &p in ix.commits[s as usize].parents.iter().skip(1) { claim(p, merged_name(&merge_msg(s)), "merge message", &mut out); }
    }
    // Nothing should be left, because every indexed commit is reachable. Damaged histories may still have loose ends.
    for s in (0..ix.len() as u32).rev() { claim(s, None, "none", &mut out); }
    // Where a line first came back: the earliest merge outside the line that has its tip as a parent.
    for s in 0..ix.len() as u32 { for &p in ix.commits[s as usize].parents.iter().skip(1) { let l = &mut out[of[p as usize] as usize]; if l.tip == p && l.join.is_none() && of[s as usize] != of[p as usize] { l.join = Some(s); } } }
    (of, out)
}

/// Parents before children, then the recorded commit time, then the position in the index. Commits that carry
/// the same second and do not descend from each other share one step, because Git cannot say which came first.
pub fn order(ix: &Index) -> (Vec<u32>, Vec<u32>, u32) {
    let n = ix.len();
    let mut left: Vec<u32> = ix.commits.iter().map(|c| c.parents.iter().collect::<HashSet<_>>().len() as u32).collect();
    let mut kids = vec![vec![]; n];
    for (i, c) in ix.commits.iter().enumerate() { for &p in c.parents.iter().collect::<HashSet<_>>() { kids[p as usize].push(i as u32); } }
    let mut heap: BinaryHeap<Reverse<(i64, u32)>> = (0..n).filter(|&i| left[i] == 0).map(|i| Reverse((ix.commits[i].ct, i as u32))).collect();
    let (mut order, mut step, mut early) = (Vec::with_capacity(n), vec![0u32; n], 0);
    let (mut now, mut at, mut open) = (0u32, i64::MIN, HashSet::<u32>::new());
    while let Some(Reverse((t, s))) = heap.pop() {
        let ps = &ix.commits[s as usize].parents;
        if ps.iter().any(|&p| ix.commits[p as usize].ct > t) { early += 1; }
        if !order.is_empty() && (t != at || ps.iter().any(|p| open.contains(p))) { now += 1; open.clear(); }
        at = t; open.insert(s); step[s as usize] = now; order.push(s);
        for &k in &kids[s as usize] { left[k as usize] -= 1; if left[k as usize] == 0 { heap.push(Reverse((ix.commits[k as usize].ct, k))); } }
    }
    (order, step, early)
}

pub fn scene(app: &App, id: &str) -> Result<Value> {
    let ix = app.index(id)?;
    let repo = app.open_repo(id)?;
    let refs = gitops::refs(&repo)?;
    let head = repo.head().ok().and_then(|h| h.peel_to_commit().ok()).and_then(|c| ix.by_oid.get(&c.id()).copied());
    let mut tips: Vec<(u8, Reverse<i64>, u32, String, &'static str)> = vec![];
    for r in refs["refs"].as_array().into_iter().flatten() {
        let Some(&s) = r["oid"].as_str().and_then(|o| Oid::from_str(o).ok()).and_then(|o| ix.by_oid.get(&o)) else { continue };
        let k = match r["kind"].as_str() { _ if r["head"] == true => 0, Some("branch") => 1, Some("remote") => 2, _ => 3 };
        tips.push((k, Reverse(ix.commits[s as usize].ct), s, r["name"].as_str().unwrap_or("").into(), ["branch", "branch", "remote branch", "tag"][k as usize]));
    }
    tips.sort();
    let mut tips: Vec<_> = tips.into_iter().map(|t| (t.2, t.3, t.4)).collect();
    // A detached HEAD still is the line that everything else is seen from.
    if let Some(h) = head { if tips.first().is_none_or(|t| t.0 != h) { tips.insert(0, (h, "HEAD".into(), "detached HEAD")); } }
    let key = format!("scene {head:?} {}", tips.iter().map(|t| format!("{}{}", t.0, t.1)).collect::<Vec<_>>().join(","));
    ix.answer(key, || {
        let sums: Vec<String> = app.db.get()?.prepare("SELECT message FROM commits WHERE repo=?1 AND seq IS NOT NULL ORDER BY seq")?.query_map([id], |r| r.get::<_, String>(0))?
            .map(|m| m.map(|m| m.lines().next().unwrap_or("").chars().take(120).collect())).collect::<rusqlite::Result<_>>()?;
        let (of, ls) = lines(&ix, &tips, |s| sums[s as usize].clone());
        let (order, step, early) = order(&ix);
        let col = |f: &dyn Fn(usize) -> Value| (0..ix.len()).map(f).collect::<Vec<_>>();
        let c = |i: usize| &ix.commits[i];
        Ok(json!({"head": head, "oid": col(&|i| json!(c(i).oid.to_string())), "sum": sums, "time": col(&|i| json!(c(i).ct)), "written": col(&|i| json!(c(i).at)), "parents": col(&|i| json!(c(i).parents)), "lost": col(&|i| json!(c(i).parent_count - c(i).parents.len())),
            "author": col(&|i| json!(c(i).author)), "authors": ix.authors.iter().map(|a| &a.0).collect::<Vec<_>>(), "keys": ix.authors.iter().map(|a| &a.1).collect::<Vec<_>>(),
            "files": col(&|i| json!(c(i).files)), "adds": col(&|i| json!(c(i).adds)), "dels": col(&|i| json!(c(i).dels)), "line": of, "order": order, "step": step, "early": early,
            "lines": ls.iter().map(|l| json!({"name": l.name, "given": l.given, "tip": l.tip, "first": l.first, "fork": l.fork, "join": l.join, "n": l.n})).collect::<Vec<_>>()}))
    })
}

/// The newest commits that all of `seqs` descend from. More than one when histories crossed.
fn bases(ix: &Index, seqs: &[u32]) -> Vec<u32> {
    let mut all = vec![true; ix.len()];
    for &s in seqs { let a = ix.ancestors(s); for (x, y) in all.iter_mut().zip(a.iter()) { *x &= *y; } }
    let (mut out, mut under) = (vec![], vec![false; ix.len()]);
    for s in (0..ix.len()).rev().filter(|&s| all[s]) {
        if !under[s] { out.push(s as u32); if out.len() >= 8 { break; } }
        for &p in &ix.commits[s].parents { under[p as usize] = true; }
    }
    out
}

pub fn group(app: &App, id: &str, revs: &[String]) -> Result<Value> {
    if revs.is_empty() || revs.len() > 300 { return Err(AppError::bad("Choose between 1 and 300 commits.")); }
    let ix = app.index(id)?;
    let repo = app.open_repo(id)?;
    let mut seqs = revs.iter().map(|r| ix.seq(gitops::resolve(&repo, r)?.id())).collect::<Result<Vec<u32>>>()?;
    seqs.sort_unstable(); seqs.dedup();
    let mut files: HashMap<u32, (Vec<u32>, u64, u64)> = HashMap::new();
    let (mut adds, mut dels, mut people) = (0u64, 0u64, BTreeMap::<u32, u32>::new());
    for &s in &seqs {
        *people.entry(ix.commits[s as usize].author).or_default() += 1;
        for e in ix.events(s) { let f = files.entry(e.path).or_default(); if f.0.last() != Some(&s) { f.0.push(s); } f.1 += e.adds as u64; f.2 += e.dels as u64; adds += e.adds as u64; dels += e.dels as u64; }
    }
    let total = files.len();
    let shared = files.values().filter(|f| f.0.len() > 1).count();
    let mut files: Vec<_> = files.into_iter().collect();
    files.sort_by(|a, b| (b.1.0.len(), b.1.1 + b.1.2, &ix.paths[a.0 as usize]).cmp(&(a.1.0.len(), a.1.1 + a.1.2, &ix.paths[b.0 as usize])));
    let mut on = vec![];
    for r in gitops::refs(&repo)?["refs"].as_array().into_iter().flatten().filter(|r| r["kind"] != "tag").take(300) {
        let Some(&t) = r["oid"].as_str().and_then(|o| Oid::from_str(o).ok()).and_then(|o| ix.by_oid.get(&o)) else { continue };
        let a = ix.ancestors(t);
        let n = seqs.iter().filter(|&&s| a[s as usize]).count();
        if n > 0 { on.push(json!({"name": r["name"], "kind": r["kind"], "contains": n})); }
    }
    on.sort_by_key(|x| Reverse(x["contains"].as_u64()));
    Ok(json!({"commits": commit_rows(app, id, &ix, &seqs, false)?, "bases": commit_rows(app, id, &ix, &bases(&ix, &seqs), false)?, "branches": on, "adds": adds, "dels": dels, "file_total": total, "file_shared": shared,
        "files": files.iter().take(400).map(|(p, f)| json!([ix.paths[*p as usize], f.0, f.1, f.2])).collect::<Vec<_>>(),
        "people": people.iter().map(|(a, n)| json!({"name": ix.authors[*a as usize].0, "key": ix.authors[*a as usize].1, "commits": n})).collect::<Vec<_>>()}))
}
