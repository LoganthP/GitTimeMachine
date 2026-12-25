//! Answers built from the index: analytics, branch relationships, impact, health, periods and pairs.
//! Every figure can be traced to commits. Relationships that are only inferred say so.
use crate::{api::commit_rows, deps, error::{AppError, Result}, exports::day, gitops, index::{Index, NONE}, App};
use git2::{Oid, Repository};
use rusqlite::params;
use serde::Deserialize;
use serde_json::{json, Value};
use std::{collections::{BTreeMap, HashMap, HashSet}, sync::Arc};

fn dir_of(p: &str) -> &str { p.rsplit_once('/').map(|x| x.0).unwrap_or("") }
fn oid_of(ix: &Index, s: u32) -> String { ix.commits[s as usize].oid.to_string() }
fn head_seq(repo: &Repository, ix: &Index) -> Result<u32> { ix.seq(repo.head()?.peel_to_commit()?.id()) }
fn resolve(repo: &Repository, ix: &Index, rev: &str) -> Result<u32> { ix.seq(gitops::resolve(repo, rev)?.id()) }
fn local(at: i64, tz: i32) -> i64 { at + tz as i64 * 60 }

// ---------- who ----------

/// The recorded identities, how they are grouped now, and groups worth considering.
pub fn identities(app: &App, id: &str) -> Result<Value> {
    app.repo_row(id)?;
    let db = app.db.get()?;
    let raw: Vec<(String, String, u32)> = db.prepare("SELECT CASE WHEN ae='' THEN an ELSE lower(ae) END k, an, COUNT(*) FROM commits WHERE repo=?1 AND seq IS NOT NULL GROUP BY k ORDER BY 3 DESC")?
        .query_map([id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?.collect::<rusqlite::Result<_>>()?;
    let set: HashMap<String, (String, String)> = db.prepare("SELECT key, person, name FROM identities WHERE repo=?1")?.query_map([id], |r| Ok((r.get(0)?, (r.get(1)?, r.get(2)?))))?.collect::<rusqlite::Result<_>>()?;
    let norm = |s: &str| s.to_lowercase().chars().filter(|c| c.is_alphanumeric()).collect::<String>();
    // The GitHub no-reply address carries the login: 123+login@users.noreply.github.com
    let handles = |k: &str, n: &str| { let l = k.split('@').next().unwrap_or(""); [norm(n), norm(l.split('+').next_back().unwrap_or(l))] };
    let near = |a: &str, b: &str| a.len() >= 4 && b.len() >= 4 && (a == b || (a.starts_with(b) || b.starts_with(a)) && a.len().abs_diff(b.len()) <= 4);
    let mut tips = vec![];
    for (i, a) in raw.iter().enumerate() { for b in &raw[i + 1..] {
        let bot = |k: &(String, String, u32)| k.1.contains("[bot]");
        if set.contains_key(&a.0) || set.contains_key(&b.0) || bot(a) || bot(b) { continue; }
        if handles(&a.0, &a.1).iter().any(|x| handles(&b.0, &b.1).iter().any(|y| near(x, y))) { tips.push(json!({"keys": [a.0, b.0], "name": a.1, "why": format!("“{}” and “{}” look alike", a.1, b.1)})); }
    } }
    Ok(json!({"identities": raw.iter().map(|(k, n, c)| json!({"key": k, "name": n, "commits": c, "person": set.get(k).map(|p| &p.0), "shown_as": set.get(k).map(|p| &p.1)})).collect::<Vec<_>>(), "suggestions": tips}))
}
#[derive(Deserialize)]
pub struct Group { pub name: String, pub keys: Vec<String> }
pub fn set_identities(app: &App, id: &str, groups: Vec<Group>) -> Result<Value> {
    app.repo_row(id)?;
    let mut db = app.db.get()?;
    let mut seen = HashSet::new();
    let tx = db.transaction()?;
    tx.execute("DELETE FROM identities WHERE repo=?1", [id])?;
    for g in groups.iter().take(500) {
        let name = g.name.trim();
        if name.is_empty() || name.len() > 200 || g.keys.is_empty() { return Err(AppError::bad("Each person needs a name and at least one identity.")); }
        for k in &g.keys {
            if k.len() > 400 || !seen.insert(k.clone()) { return Err(AppError::bad("An identity can belong to one person only.")); }
            tx.execute("INSERT INTO identities VALUES(?1,?2,?3,?4)", params![id, k, g.keys[0], name])?;
        }
    }
    tx.execute("UPDATE repos SET version=version+1 WHERE id=?1", [id])?;
    tx.commit()?;
    drop(db);
    app.indexes.lock().unwrap().remove(id);
    identities(app, id)
}

// ---------- how much ----------

#[derive(Deserialize, Default)]
#[serde(default)]
pub struct Range { #[serde(rename = "ref")] pub rev: String, pub since: String, pub until: String, pub person: String, pub path: String, pub without: String }
impl Range {
    /// Commits in scope, oldest first. Days are the author's own calendar days, as everywhere in the app.
    fn seqs(&self, repo: &Repository, ix: &Index) -> Result<Vec<u32>> {
        let reach = if self.rev.is_empty() { None } else { Some(ix.ancestors(resolve(repo, ix, &self.rev)?)) };
        Ok((0..ix.len() as u32).filter(|&s| {
            let c = &ix.commits[s as usize];
            let d = day(c.at, c.atz);
            reach.as_ref().is_none_or(|r| r[s as usize]) && (self.since.is_empty() || d >= self.since) && (self.until.is_empty() || d <= self.until)
                && (self.person.is_empty() || ix.authors[c.author as usize].1 == self.person)
        }).collect())
    }
    fn keeps(&self, p: &str) -> bool {
        (self.path.is_empty() || p == self.path || p.starts_with(&format!("{}/", self.path.trim_end_matches('/'))))
            && !self.without.split(',').map(|x| x.trim().trim_start_matches('.')).any(|x| !x.is_empty() && p.ends_with(&format!(".{x}")))
    }
}

pub fn analytics(app: &App, id: &str, q: &Range) -> Result<Value> {
    let ix = app.index(id)?;
    let repo = app.open_repo(id)?;
    let seqs = q.seqs(&repo, &ix)?;
    let filtered = !q.path.is_empty() || !q.without.is_empty();
    #[derive(Default)]
    struct F { n: u32, adds: u64, dels: u64, last: u32, who: HashSet<u32>, gone: bool }
    let mut files: HashMap<u32, F> = HashMap::new();
    let (mut days, mut punch) = (BTreeMap::<String, (u32, u64, u64)>::new(), [[0u32; 24]; 7]);
    let mut people: HashMap<u32, (u32, u64, u64, BTreeMap<String, u32>)> = HashMap::new();
    let mut kinds = BTreeMap::<char, u32>::new();
    let (mut n, mut merges, mut adds, mut dels, mut changes) = (0u32, 0, 0u64, 0u64, 0u32);
    let mut sized: Vec<(u64, usize, u32)> = vec![];
    for s in seqs {
        let c = &ix.commits[s as usize];
        let ev: Vec<_> = ix.events(s).iter().filter(|e| q.keeps(&ix.paths[e.path as usize])).collect();
        if filtered && ev.is_empty() { continue; }
        let (a, d) = ev.iter().fold((0u64, 0u64), |x, e| (x.0 + e.adds as u64, x.1 + e.dels as u64));
        n += 1; merges += (c.parent_count > 1) as u32; adds += a; dels += d; changes += ev.len() as u32;
        let e = days.entry(day(c.at, c.atz)).or_default(); e.0 += 1; e.1 += a; e.2 += d;
        let l = local(c.at, c.atz);
        punch[((l.div_euclid(86400) + 3).rem_euclid(7)) as usize][(l.rem_euclid(86400) / 3600) as usize] += 1;
        let p = people.entry(c.author).or_default(); p.0 += 1; p.1 += a; p.2 += d; *p.3.entry(day(c.at, c.atz)[..7].to_string()).or_default() += 1;
        if c.parent_count < 2 { sized.push((a + d, ev.len(), s)); }
        for e in ev {
            *kinds.entry(e.status).or_default() += 1;
            let f = files.entry(e.path).or_default();
            f.n += 1; f.adds += e.adds as u64; f.dels += e.dels as u64; f.last = s; f.who.insert(c.author); f.gone = e.status == 'D';
        }
    }
    let mut dirs: HashMap<&str, (u32, u64, u64, HashSet<u32>)> = HashMap::new();
    for (p, f) in &files { let d = dirs.entry(dir_of(&ix.paths[*p as usize])).or_default(); d.0 += f.n; d.1 += f.adds; d.2 += f.dels; d.3.extend(&f.who); }
    let mut dirs: Vec<_> = dirs.into_iter().map(|(k, d)| json!([k, d.0, d.1, d.2, d.3.len()])).collect();
    dirs.sort_by_key(|d| std::cmp::Reverse(d[1].as_u64()));
    let total_files = files.len();
    let mut files: Vec<_> = files.into_iter().collect();
    files.sort_by(|a, b| (b.1.n, b.1.adds + b.1.dels, a.0).cmp(&(a.1.n, a.1.adds + a.1.dels, b.0)));
    // The page draws the busiest files one by one. The others are summed up per folder, so that nothing is left out silently.
    let mut rest: BTreeMap<&str, (u32, u32, u64, u64, i64)> = BTreeMap::new();
    for (p, f) in files.iter().skip(1500) { let d = rest.entry(dir_of(&ix.paths[*p as usize])).or_default(); d.0 += 1; d.1 += f.n; d.2 += f.adds; d.3 += f.dels; d.4 = d.4.max(ix.commits[f.last as usize].at); }
    sized.sort_by_key(|x| std::cmp::Reverse((x.0, x.1)));
    let big: Vec<u32> = sized.iter().take(12).map(|x| x.2).collect();
    let mut people: Vec<_> = people.into_iter().map(|(a, p)| json!({"name": ix.authors[a as usize].0, "key": ix.authors[a as usize].1, "commits": p.0, "adds": p.1, "dels": p.2, "months": p.3})).collect();
    people.sort_by_key(|p| std::cmp::Reverse(p["commits"].as_u64()));
    Ok(json!({"commits": n, "merges": merges, "adds": adds, "dels": dels, "changes": changes, "paths": total_files, "days": days.iter().map(|(k, v)| json!([k, v.0, v.1, v.2])).collect::<Vec<_>>(),
        "punch": punch, "people": people, "kinds": kinds.into_iter().map(|(k, v)| (k.to_string(), v)).collect::<BTreeMap<_, _>>(), "dirs": dirs,
        "files": files.iter().take(1500).map(|(p, f)| json!([ix.paths[*p as usize], f.n, f.adds, f.dels, oid_of(&ix, f.last), ix.commits[f.last as usize].at, f.who.len(), f.gone])).collect::<Vec<_>>(),
        "rest": rest.iter().map(|(k, d)| json!([k, d.0, d.1, d.2, d.3, d.4])).collect::<Vec<_>>(),
        "largest": commit_rows(app, id, &ix, &big, false)?}))
}

// ---------- lives: every file along the main line ----------

/// The first-parent line of a branch with the exact file changes between neighbours, so that a page can
/// rebuild the set of files at any of these commits by itself.
pub fn lives(app: &App, id: &str, rev: &str) -> Result<Value> {
    let ix = app.index(id)?;
    let repo = app.open_repo(id)?;
    let tip = if rev.is_empty() { head_seq(&repo, &ix)? } else { resolve(&repo, &ix, rev)? };
    ix.answer(format!("lives {tip}"), || {
        let mut line = ix.first_parents(tip); line.reverse();
        if line.len() > 20_000 { return Err(AppError::bad("This branch has more than 20,000 commits on its main line, which is too many to replay at once.").hint("Choose an older tag or branch as the end point.")); }
        let mut ids: HashMap<String, usize> = HashMap::new();
        let mut paths: Vec<(String, i64, i64, i64)> = vec![]; // path, born, died (-1), came from (-1)
        let mut events: Vec<Vec<Value>> = vec![];
        let mut rows = commit_rows(app, id, &ix, &line, false)?;
        // The last version whose folders could be read, and whether one was skipped since.
        let (mut good, mut gap): (Option<git2::Oid>, bool) = (None, false);
        for (pos, &s) in line.iter().enumerate() {
            let c = &ix.commits[s as usize];
            let tree = repo.find_commit(c.oid).and_then(|c| c.tree());
            let before = if gap { good } else { c.parents.first().map(|&p| ix.commits[p as usize].oid) };
            let ch: Vec<(String, Option<String>, char, u32, u32)> = if tree.is_err() { gap = true; vec![] } else if gap || (c.parent_count > 1 && !c.parents.is_empty()) {
                // The index keeps only conflict changes for merges. Here the merge brings its whole branch.
                let a = before.map(|o| repo.find_commit(o).and_then(|c| c.tree())).transpose()?;
                let d = gitops::diff_changes(&repo, a.as_ref(), Some(tree.as_ref().unwrap()))?;
                gap = false;
                rows[pos]["adds"] = json!(d.iter().map(|x| x.adds).sum::<u32>()); rows[pos]["dels"] = json!(d.iter().map(|x| x.dels).sum::<u32>()); rows[pos]["files"] = json!(d.len());
                d.into_iter().map(|x| (x.path, x.old_path, x.status, x.adds, x.dels)).collect()
            } else { ix.events(s).iter().map(|e| (ix.paths[e.path as usize].clone(), (e.old != NONE).then(|| ix.paths[e.old as usize].clone()), e.status, e.adds, e.dels)).collect() };
            if !gap { good = Some(c.oid); }
            let mut ev = vec![];
            for (p, old, st, a, d) in ch {
                let from = old.as_ref().filter(|_| st == 'R').and_then(|o| ids.get(o).copied());
                if let Some(f) = from { paths[f].2 = pos as i64; }
                let i = match ids.get(&p) { Some(&i) if paths[i].2 < 0 => i, _ => { ids.insert(p.clone(), paths.len()); paths.push((p, pos as i64, -1, from.map(|f| f as i64).unwrap_or(-1))); paths.len() - 1 } };
                if st == 'D' { paths[i].2 = pos as i64; }
                ev.push(json!([i, st, a, d]));
            }
            if paths.len() > 60_000 { return Err(AppError::bad("This history touches more than 60,000 files, which is too many to replay in the browser.")); }
            events.push(ev);
        }
        Ok(json!({"commits": rows, "events": events, "paths": paths.iter().map(|p| json!([p.0, p.1, p.2, p.3])).collect::<Vec<_>>()}))
    })
}

// ---------- branches ----------

pub fn branches(app: &App, id: &str) -> Result<Value> {
    let ix = app.index(id)?;
    let repo = app.open_repo(id)?;
    let head = head_seq(&repo, &ix)?;
    let refs = gitops::refs(&repo)?;
    let hr = ix.ancestors(head);
    let newest = ix.commits.iter().map(|c| c.ct).max().unwrap_or(0);
    let mut main = ix.first_parents(head); main.reverse();
    let at: HashMap<u32, usize> = main.iter().enumerate().map(|(i, s)| (*s, i)).collect();
    // Where on the main line a side commit hangs: the newest main-line commit it descends from.
    let base_on_main = |r: &[bool]| main.iter().rposition(|&s| r[s as usize]);
    let mut out = vec![];
    for r in refs["refs"].as_array().into_iter().flatten().filter(|r| r["kind"] != "tag").take(300) {
        let Some(&tip) = r["oid"].as_str().and_then(|o| Oid::from_str(o).ok()).and_then(|o| ix.by_oid.get(&o)) else { continue };
        let br = ix.ancestors(tip);
        let own: Vec<u32> = (0..=tip).filter(|&i| br[i as usize] && !hr[i as usize]).collect();
        let behind = (0..=head).filter(|&i| hr[i as usize] && !br[i as usize]).count();
        let fork = repo.merge_base(ix.commits[tip as usize].oid, ix.commits[head as usize].oid).ok().and_then(|o| ix.by_oid.get(&o).copied());
        // Merged: the first main-line commit that contains the tip, when the tip is not on the line itself.
        let merged = (hr[tip as usize] && !at.contains_key(&tip)).then(|| { let d = ix.descendants(tip); main.iter().copied().find(|&s| d[s as usize]) }).flatten();
        let c = &ix.commits[tip as usize];
        let who: HashSet<u32> = own.iter().map(|&s| ix.commits[s as usize].author).collect();
        out.push(json!({"name": r["name"], "kind": r["kind"], "head": r["head"], "oid": r["oid"], "time": c.ct, "summary": r["summary"], "author": ix.authors[c.author as usize].0,
            "ahead": own.len(), "behind": behind, "fork": fork.map(|s| oid_of(&ix, s)), "fork_time": fork.map(|s| ix.commits[s as usize].ct), "fork_pos": base_on_main(&br), "tip_pos": at.get(&tip),
            "merged": merged.map(|s| oid_of(&ix, s)), "merged_pos": merged.and_then(|s| at.get(&s)), "people": who.len(), "own": own.iter().rev().take(60).map(|&s| json!([oid_of(&ix, s), ix.commits[s as usize].ct])).collect::<Vec<_>>(),
            "age_days": (newest - c.ct) / 86400, "state": if r["head"] == true { "current" } else if tip == head { "same" } else if hr[tip as usize] { "merged" } else if newest - c.ct > 90 * 86400 { "stale" } else { "open" }}));
    }
    // Past merges into the main line, including branches that no longer exist.
    let mut past = vec![];
    for &s in main.iter().rev() {
        let c = &ix.commits[s as usize];
        if c.parent_count < 2 || past.len() >= 400 { continue; }
        for &p in c.parents.iter().skip(1) {
            let (a, b) = (ix.ancestors(c.parents[0]), ix.ancestors(p));
            let n = (0..=p).filter(|&i| b[i as usize] && !a[i as usize]).count();
            let msg = repo.find_commit(c.oid)?.summary().unwrap_or("").to_string();
            let name = crate::scene::merged_name(&msg);
            past.push(json!({"oid": oid_of(&ix, s), "time": c.ct, "pos": at[&s], "fork_pos": main.iter().rposition(|&m| b[m as usize] && a[m as usize]), "commits": n, "tip": oid_of(&ix, p), "summary": msg, "name": name}));
        }
    }
    Ok(json!({"head": refs["head"], "head_branch": refs["head_branch"], "main": main.iter().map(|&s| json!([oid_of(&ix, s), ix.commits[s as usize].ct])).collect::<Vec<_>>(), "branches": out, "past": past, "newest": newest}))
}

// ---------- relationships ----------

/// Files that changed in the same commits as `paths`. Large commits are left out because they relate everything.
fn together(ix: &Index, paths: &HashSet<u32>, reach: &[bool]) -> Vec<Value> {
    let mut n: HashMap<u32, (u32, Vec<u32>)> = HashMap::new();
    let (mut own, mut all) = (0u32, HashMap::<u32, u32>::new());
    for s in (0..ix.len() as u32).filter(|&s| reach[s as usize] && ix.commits[s as usize].parent_count < 2) {
        let ev = ix.events(s);
        if ev.len() > 40 { continue; }
        for e in ev { *all.entry(e.path).or_default() += 1; }
        if !ev.iter().any(|e| paths.contains(&e.path)) { continue; }
        own += 1;
        for e in ev.iter().filter(|e| !paths.contains(&e.path)) { let x = n.entry(e.path).or_default(); x.0 += 1; x.1.push(s); }
    }
    let mut v: Vec<_> = n.into_iter().filter(|x| x.1.0 >= 2).collect();
    v.sort_by(|a, b| (b.1.0, all[&a.0], a.0).cmp(&(a.1.0, all[&b.0], b.0)));
    v.into_iter().take(40).map(|(p, (k, s))| json!({"path": ix.paths[p as usize], "together": k, "of": own, "changes": all[&p], "evidence": s.iter().rev().take(5).map(|&s| oid_of(ix, s)).collect::<Vec<_>>()})).collect()
}

pub fn impact(app: &App, id: &str, rev: &str) -> Result<Value> {
    let ix = app.index(id)?;
    let repo = app.open_repo(id)?;
    let c = gitops::resolve(&repo, rev)?;
    let seq = ix.seq(c.id())?;
    ix.answer(format!("impact {seq}"), || {
        let parent = c.parent(0).ok();
        let ch = gitops::diff_changes(&repo, parent.as_ref().map(|p| p.tree()).transpose()?.as_ref(), Some(&c.tree()?))?;
        let names: HashSet<&str> = ch.iter().map(|c| c.path.as_str()).collect();
        let ids: HashSet<u32> = ch.iter().filter_map(|c| ix.path_ids.get(&c.path).copied()).collect();
        let mut dirs: BTreeMap<&str, (u32, u32, u32)> = BTreeMap::new();
        for x in &ch { let d = dirs.entry(dir_of(&x.path)).or_default(); d.0 += 1; d.1 += x.adds; d.2 += x.dels; }
        // Importers after the change; for deleted files, who imported them just before.
        let g = deps::scan(&repo, &ix, &c)?;
        let mut users: Vec<Value> = g.edges.iter().filter(|e| names.contains(e.to.as_str())).map(|e| json!({"from": e.from, "to": e.to, "line": e.line, "spec": e.spec, "stated": e.stated, "changed": names.contains(e.from.as_str())})).collect();
        let gone: HashSet<&str> = ch.iter().filter(|c| c.status == 'D').map(|c| c.path.as_str()).collect();
        if let (Some(p), false) = (&parent, gone.is_empty()) {
            users.extend(deps::scan(&repo, &ix, p)?.edges.iter().filter(|e| gone.contains(e.to.as_str()) && !gone.contains(e.from.as_str())).map(|e| json!({"from": e.from, "to": e.to, "line": e.line, "spec": e.spec, "stated": e.stated, "changed": names.contains(e.from.as_str()), "before": true})));
        }
        let uses: Vec<Value> = g.edges.iter().filter(|e| names.contains(e.from.as_str()) && !names.contains(e.to.as_str())).map(|e| json!({"from": e.from, "to": e.to, "line": e.line, "stated": e.stated})).collect();
        // Two steps away through stated imports only.
        let direct: HashSet<&str> = g.edges.iter().filter(|e| names.contains(e.to.as_str())).map(|e| e.from.as_str()).filter(|f| !names.contains(f)).collect();
        let mut further: Vec<&str> = g.edges.iter().filter(|e| e.stated && direct.contains(e.to.as_str()) && !direct.contains(e.from.as_str()) && !names.contains(e.from.as_str())).map(|e| e.from.as_str()).collect();
        further.sort(); further.dedup();
        let touch = |s: &u32| *s != seq && ix.commits[*s as usize].parent_count < 2 && ix.events(*s).iter().any(|e| ids.contains(&e.path));
        let before: Vec<u32> = { let r = ix.ancestors(seq); (0..seq).rev().filter(|&s| r[s as usize]).filter(touch).take(8).collect() };
        let after: Vec<u32> = { let d = ix.descendants(seq); (seq + 1..ix.len() as u32).filter(|&s| d[s as usize]).filter(touch).take(8).collect() };
        let refs = gitops::refs(&repo)?;
        let (mut has, mut lacks) = (vec![], vec![]);
        for r in refs["refs"].as_array().into_iter().flatten().filter(|r| r["kind"] != "tag").take(300) {
            let Some(&t) = r["oid"].as_str().and_then(|o| Oid::from_str(o).ok()).and_then(|o| ix.by_oid.get(&o)) else { continue };
            if t >= seq && ix.ancestors(t)[seq as usize] { has.push(r["name"].clone()); } else { lacks.push(r["name"].clone()); }
        }
        let (nu, ns) = (users.len(), uses.len());
        Ok(json!({"commit": commit_rows(app, id, &ix, &[seq], true)?.pop(), "parent": parent.map(|p| p.id().to_string()), "changes": ch.iter().take(2000).collect::<Vec<_>>(), "total": ch.len(),
            "dirs": dirs.iter().map(|(k, v)| json!([k, v.0, v.1, v.2])).collect::<Vec<_>>(), "users": users.into_iter().take(600).collect::<Vec<_>>(), "users_total": nu, "uses": uses.into_iter().take(200).collect::<Vec<_>>(), "uses_total": ns, "further": further.iter().take(100).collect::<Vec<_>>(),
            "together": together(&ix, &ids, &vec![true; ix.len()]), "before": commit_rows(app, id, &ix, &before, false)?, "after": commit_rows(app, id, &ix, &after, false)?,
            "contained": has, "missing": lacks, "scan": {"scanned": g.scanned, "skipped": g.skipped}}))
    })
}

/// The life of a file (renames followed) or of everything below a folder.
pub fn lens(app: &App, id: &str, rev: &str, path: &str) -> Result<Value> {
    let ix = app.index(id)?;
    let repo = app.open_repo(id)?;
    let c = gitops::resolve(&repo, rev)?;
    let seq = ix.seq(c.id())?;
    let path = path.trim_matches('/');
    let tree = c.tree()?;
    let here = if path.is_empty() { Some(git2::ObjectType::Tree) } else { tree.get_path(std::path::Path::new(path)).ok().and_then(|e| e.kind()) };
    let is_file = here == Some(git2::ObjectType::Blob) || (here.is_none() && ix.path_ids.contains_key(path));
    let mut names: Vec<String> = vec![path.into()];
    let reach = ix.ancestors(seq);
    let prefix = if path.is_empty() { String::new() } else { format!("{path}/") };
    // seq -> (status, adds, dels, files, the path at that time)
    let mut life: Vec<(u32, char, u64, u64, u32, String, Option<String>)> = vec![];
    if is_file {
        for (s, e) in ix.file_history(path, seq) {
            let p = ix.paths[e.path as usize].clone();
            if !names.contains(&p) { names.push(p.clone()); }
            life.push((s, e.status, e.adds as u64, e.dels as u64, 1, p, (e.old != NONE).then(|| ix.paths[e.old as usize].clone())));
        }
    } else {
        for s in (0..=seq).rev().filter(|&s| reach[s as usize]) {
            let ev: Vec<_> = ix.events(s).iter().filter(|e| ix.paths[e.path as usize].starts_with(&prefix)).collect();
            if ev.is_empty() { continue; }
            let all = |c: char| ev.iter().all(|e| e.status == c);
            life.push((s, if all('A') { 'A' } else if all('D') { 'D' } else { 'M' }, ev.iter().map(|e| e.adds as u64).sum(), ev.iter().map(|e| e.dels as u64).sum(), ev.len() as u32, path.into(), None));
        }
        if life.is_empty() && here.is_none() { return Err(AppError::missing(format!("Nothing named “{path}” appears in this history.")).hint("Check the spelling, or choose a commit on another branch.")); }
    }
    let mut who: HashMap<u32, (u32, u64, u64, u32, u32)> = HashMap::new();
    for l in &life { let a = ix.commits[l.0 as usize].author; let w = who.entry(a).or_insert((0, 0, 0, l.0, l.0)); w.0 += 1; w.1 += l.2; w.2 += l.3; w.3 = w.3.min(l.0); w.4 = w.4.max(l.0); }
    let mut who: Vec<_> = who.into_iter().collect(); who.sort_by_key(|w| std::cmp::Reverse(w.1.0));
    // For a folder: when each member lived.
    let mut members: BTreeMap<u32, (u32, u32, u32, bool)> = BTreeMap::new();
    if !is_file { for s in (0..=seq).filter(|&s| reach[s as usize]) { for e in ix.events(s) { if ix.paths[e.path as usize].starts_with(&prefix) { let m = members.entry(e.path).or_insert((s, s, 0, false)); m.1 = s; m.2 += 1; m.3 = e.status == 'D'; } if e.old != NONE && e.status == 'R' { if let Some(m) = members.get_mut(&e.old) { m.1 = s; m.3 = true; } } } } }
    let ids: HashSet<u32> = if is_file { names.iter().filter_map(|n| ix.path_ids.get(n).copied()).collect() } else { members.keys().copied().collect() };
    let g = deps::scan(&repo, &ix, &c)?;
    let inside = |p: &str| if is_file { p == path } else { p.starts_with(&prefix) };
    let edge = |e: &deps::Edge| json!({"from": e.from, "to": e.to, "line": e.line, "stated": e.stated});
    let total = life.len();
    let mut m: Vec<_> = members.into_iter().collect(); m.sort_by_key(|x| std::cmp::Reverse(x.1.2));
    let rows = commit_rows(app, id, &ix, &life.iter().take(1500).map(|l| l.0).collect::<Vec<_>>(), false)?;
    Ok(json!({"path": path, "file": is_file, "exists": here.is_some(), "commit": c.id().to_string(), "names": names, "total": total,
        "life": rows.into_iter().zip(&life).map(|(mut r, l)| { r["change"] = json!({"status": l.1, "adds": l.2, "dels": l.3, "files": l.4, "path": l.5, "old_path": l.6}); r }).collect::<Vec<_>>(),
        "people": who.iter().map(|(a, w)| json!({"name": ix.authors[*a as usize].0, "key": ix.authors[*a as usize].1, "changes": w.0, "adds": w.1, "dels": w.2, "first": ix.commits[w.3 as usize].at, "last": ix.commits[w.4 as usize].at})).collect::<Vec<_>>(),
        "members": m.iter().take(400).map(|(p, x)| json!([ix.paths[*p as usize], ix.commits[x.0 as usize].at, ix.commits[x.1 as usize].at, x.2, x.3])).collect::<Vec<_>>(), "member_total": m.len(),
        "together": together(&ix, &ids, &reach), "users": g.edges.iter().filter(|e| inside(&e.to) && !inside(&e.from)).take(200).map(edge).collect::<Vec<_>>(), "uses": g.edges.iter().filter(|e| inside(&e.from) && !inside(&e.to)).take(200).map(edge).collect::<Vec<_>>()}))
}

pub fn architecture(app: &App, id: &str, rev: &str, base: Option<&str>) -> Result<Value> {
    let ix = app.index(id)?;
    let repo = app.open_repo(id)?;
    let c = gitops::resolve(&repo, rev)?;
    let b = base.filter(|b| !b.is_empty()).map(|b| gitops::resolve(&repo, b)).transpose()?;
    let g = deps::scan(&repo, &ix, &c)?;
    let old = b.as_ref().map(|b| deps::scan(&repo, &ix, b)).transpose()?;
    let state = gitops::state_at(&repo, &ix, &c)?;
    let changes = b.as_ref().map(|b| gitops::diff_changes(&repo, Some(&b.tree()?), Some(&c.tree()?))).transpose()?;
    let key = |e: &deps::Edge| (e.from.clone(), e.to.clone());
    let had: HashSet<_> = old.iter().flat_map(|g| g.edges.iter().map(key)).collect();
    let has: HashSet<_> = g.edges.iter().map(key).collect();
    let mut edges: Vec<Value> = g.edges.iter().map(|e| json!([e.from, e.to, e.line, e.stated, if old.is_some() && !had.contains(&key(e)) { "added" } else { "same" }])).collect();
    if let Some(o) = &old { edges.extend(o.edges.iter().filter(|e| !has.contains(&key(e))).map(|e| json!([e.from, e.to, e.line, e.stated, "removed"]))); }
    // Pairs that keep changing in the same commits, whatever the code says.
    let reach = ix.ancestors(ix.seq(c.id())?);
    let (mut pair, mut single) = (HashMap::<(u32, u32), u32>::new(), HashMap::<u32, u32>::new());
    for s in (0..ix.len() as u32).filter(|&s| reach[s as usize] && ix.commits[s as usize].parent_count < 2) {
        let ev = ix.events(s);
        for e in ev { *single.entry(e.path).or_default() += 1; }
        if ev.len() > 20 { continue; }
        for (i, a) in ev.iter().enumerate() { for b in &ev[i + 1..] { *pair.entry((a.path.min(b.path), a.path.max(b.path))).or_default() += 1; } }
    }
    let alive: HashSet<&str> = state["files"].as_array().into_iter().flatten().filter_map(|f| f[0].as_str()).collect();
    let mut co: Vec<_> = pair.into_iter().filter(|((a, b), n)| *n >= 3 && *n * 2 >= single[a].min(single[b]) && alive.contains(ix.paths[*a as usize].as_str()) && alive.contains(ix.paths[*b as usize].as_str())).collect();
    co.sort_by_key(|x| (std::cmp::Reverse(x.1), x.0));
    Ok(json!({"commit": c.id().to_string(), "base": b.map(|b| b.id().to_string()), "files": state["files"], "total": state["total"], "changes": changes, "edges": edges.iter().take(8000).collect::<Vec<_>>(), "edge_total": edges.len(),
        "cochange": co.iter().take(400).map(|((a, b), n)| json!([ix.paths[*a as usize], ix.paths[*b as usize], n, single[a], single[b]])).collect::<Vec<_>>(), "external": g.external.iter().take(60).collect::<Vec<_>>(), "scanned": g.scanned, "skipped": g.skipped}))
}

// ---------- since ----------

#[derive(Deserialize, Default)]
#[serde(default)]
pub struct Since { pub from: String, pub to: String, pub from_day: String, pub to_day: String, #[serde(rename = "ref")] pub rev: String }

pub fn since(app: &App, id: &str, q: &Since) -> Result<Value> {
    let ix = app.index(id)?;
    let repo = app.open_repo(id)?;
    let tip = if q.rev.is_empty() { head_seq(&repo, &ix)? } else { resolve(&repo, &ix, &q.rev)? };
    // A day means: the branch as it stood at the end of that day, following its main line.
    let on = |d: &str| -> Result<u32> {
        let line = ix.first_parents(tip);
        line.iter().copied().find(|&s| day(ix.commits[s as usize].at, ix.commits[s as usize].atz).as_str() <= d).ok_or_else(|| AppError::bad(format!("The branch had no commits by {d}.")).hint(format!("Its first commit is from {}.", line.last().map(|&s| day(ix.commits[s as usize].at, ix.commits[s as usize].atz)).unwrap_or_default())))
    };
    let a = if !q.from_day.is_empty() { on(&q.from_day)? } else { resolve(&repo, &ix, if q.from.is_empty() { "HEAD" } else { &q.from })? };
    let b = if !q.to_day.is_empty() { on(&q.to_day)? } else if q.to.is_empty() { tip } else { resolve(&repo, &ix, &q.to)? };
    let (ra, rb) = (ix.ancestors(a), ix.ancestors(b));
    let (sa, sb) = (repo.find_commit(ix.commits[a as usize].oid)?, repo.find_commit(ix.commits[b as usize].oid)?);
    let ch = gitops::diff_changes(&repo, Some(&sa.tree()?), Some(&sb.tree()?))?;
    let new: Vec<u32> = (0..=b).rev().filter(|&s| rb[s as usize] && !ra[s as usize]).collect();
    let lost = (0..=a).filter(|&s| ra[s as usize] && !rb[s as usize]).count();
    let mut dirs: HashMap<&str, [u64; 6]> = HashMap::new();
    let mut kinds = BTreeMap::<String, u32>::new();
    for c in &ch {
        let d = dirs.entry(dir_of(&c.path)).or_default();
        match c.status { 'A' => d[0] += 1, 'D' => d[1] += 1, 'R' | 'C' => d[3] += 1, _ => d[2] += 1 }
        d[4] += c.adds as u64; d[5] += c.dels as u64;
        *kinds.entry(c.status.to_string()).or_default() += 1;
    }
    let mut dirs: Vec<_> = dirs.into_iter().collect(); dirs.sort_by_key(|d| (std::cmp::Reverse(d.1[4] + d.1[5]), d.0));
    let mut who: HashMap<u32, (u32, u64, u64)> = HashMap::new();
    for &s in &new { let c = &ix.commits[s as usize]; let w = who.entry(c.author).or_default(); w.0 += 1; w.1 += c.adds as u64; w.2 += c.dels as u64; }
    let mut who: Vec<_> = who.into_iter().collect(); who.sort_by_key(|w| std::cmp::Reverse(w.1));
    let known: HashSet<u32> = (0..=a).filter(|&s| ra[s as usize]).map(|s| ix.commits[s as usize].author).collect();
    let set: HashSet<u32> = new.iter().copied().collect();
    let refs = gitops::refs(&repo)?;
    let tags: Vec<Value> = refs["refs"].as_array().into_iter().flatten().filter(|r| r["kind"] == "tag" && r["oid"].as_str().and_then(|o| Oid::from_str(o).ok()).and_then(|o| ix.by_oid.get(&o)).is_some_and(|s| set.contains(s))).cloned().collect();
    let mut big: Vec<u32> = new.iter().copied().filter(|&s| ix.commits[s as usize].parent_count < 2).collect();
    big.sort_by_key(|&s| std::cmp::Reverse(ix.commits[s as usize].adds as u64 + ix.commits[s as usize].dels as u64));
    let merges: Vec<u32> = new.iter().copied().filter(|&s| ix.commits[s as usize].parent_count > 1).take(30).collect();
    // Plain statements assembled from the figures above.
    let (adds, dels): (u64, u64) = ch.iter().fold((0, 0), |x, c| (x.0 + c.adds as u64, x.1 + c.dels as u64));
    let n = |k: &str| kinds.get(k).copied().unwrap_or(0);
    let pl = |n: u64, w: &str| format!("{n} {w}{}", if n == 1 { "" } else { "s" });
    let mut say = vec![];
    if new.is_empty() && lost == 0 { say.push("Both sides are the same commit.".to_string()); } else if new.is_empty() { say.push(format!("The second version is older. It lacks {} that the first one has.", pl(lost as u64, "commit"))); }
    else {
        say.push(format!("{} by {} changed {}.", pl(new.len() as u64, "commit"), pl(who.len() as u64, "person").replace("persons", "people"), pl(ch.len() as u64, "file")));
        if lost > 0 { say.push(format!("The two versions have diverged: the first has {} that the second lacks.", pl(lost as u64, "commit"))); }
        if n("A") + n("D") + n("R") > 0 { say.push(format!("{} added, {} deleted and {} renamed.", n("A"), n("D"), n("R"))); }
        if let Some((d, x)) = dirs.first() { let t = x[4] + x[5]; if adds + dels > 0 { say.push(format!("{}% of the changed lines are in {}.", t * 100 / (adds + dels), if d.is_empty() { "the top folder".into() } else { format!("{d}/") })); } }
        let fresh: Vec<&str> = who.iter().filter(|w| !known.contains(&w.0)).map(|w| ix.authors[w.0 as usize].0.as_str()).collect();
        if !fresh.is_empty() { say.push(format!("First commits in this history from {}.", fresh.join(", "))); }
        if !tags.is_empty() { say.push(format!("Tagged in between: {}.", tags.iter().filter_map(|t| t["name"].as_str()).collect::<Vec<_>>().join(", "))); }
    }
    let one = |s: u32| commit_rows(app, id, &ix, &[s], false).map(|mut v| v.pop());
    Ok(json!({"from": one(a)?, "to": one(b)?, "summary": say, "files": ch.len(), "adds": adds, "dels": dels, "kinds": kinds, "lost": lost, "commit_total": new.len(),
        "dirs": dirs.iter().map(|(k, v)| json!([k, v])).collect::<Vec<_>>(), "changes": ch.into_iter().take(3000).collect::<Vec<_>>(), "commits": commit_rows(app, id, &ix, &new.iter().take(500).copied().collect::<Vec<_>>(), false)?,
        "people": who.iter().map(|(a, w)| json!({"name": ix.authors[*a as usize].0, "key": ix.authors[*a as usize].1, "commits": w.0, "adds": w.1, "dels": w.2, "new": !known.contains(a)})).collect::<Vec<_>>(),
        "tags": tags, "merges": commit_rows(app, id, &ix, &merges, false)?, "largest": commit_rows(app, id, &ix, &big.iter().take(6).copied().collect::<Vec<_>>(), false)?}))
}

// ---------- health ----------

/// Investigation signals. Each one states its rule and lists the evidence.
pub fn health(app: &App, id: &str) -> Result<Value> {
    let ix = app.index(id)?;
    let repo = app.open_repo(id)?;
    if ix.is_empty() { return Ok(json!({"signals": [], "checks": []})); }
    let head = head_seq(&repo, &ix)?;
    let present: HashMap<String, u64> = gitops::state_at(&repo, &ix, &repo.find_commit(ix.commits[head as usize].oid)?)?["files"].as_array().into_iter().flatten().map(|f| (f[0].as_str().unwrap_or("").into(), f[1].as_u64().unwrap_or(0))).collect();
    let real: Vec<u32> = (0..ix.len() as u32).filter(|&s| ix.commits[s as usize].parent_count < 2).collect();
    let mut sig = vec![];
    let mut add = |key: &str, title: &str, rule: String, found: String, ev: Vec<Value>| if !ev.is_empty() { sig.push(json!({"id": key, "title": title, "rule": rule, "found": found, "evidence": ev})); };
    // Files changed far more often than the rest.
    let mut touch: HashMap<u32, (u32, u32)> = HashMap::new();
    for &s in &real { for e in ix.events(s) { let t = touch.entry(e.path).or_insert((0, s)); t.0 += 1; t.1 = s; } }
    let mut hot: Vec<_> = touch.iter().filter(|(p, _)| present.contains_key(&ix.paths[**p as usize])).map(|(p, t)| (t.0, t.1, *p)).collect();
    hot.sort_by_key(|h| (std::cmp::Reverse(h.0), h.2));
    let floor = 5.max(real.len() as u32 / 20);
    let ev: Vec<_> = hot.iter().filter(|h| h.0 >= floor).take(10).map(|h| json!({"path": ix.paths[h.2 as usize], "oid": oid_of(&ix, h.1), "value": format!("{} changes", h.0)})).collect();
    add("hot-files", "Files that change often", format!("At least {floor} changes, or one in twenty commits."), format!("{} files", hot.iter().filter(|h| h.0 >= floor).count()), ev);
    // Folders that take part in a large share of recent work.
    let recent: Vec<u32> = real.iter().rev().take(60).copied().collect();
    if recent.len() >= 12 {
        let mut d: HashMap<&str, (u32, u32)> = HashMap::new();
        for &s in &recent { let u: HashSet<&str> = ix.events(s).iter().map(|e| dir_of(&ix.paths[e.path as usize])).collect(); for x in u { let v = d.entry(x).or_insert((0, s)); v.0 += 1; } }
        let mut v: Vec<_> = d.into_iter().filter(|x| x.1.0 as usize * 3 >= recent.len()).collect(); v.sort_by_key(|x| std::cmp::Reverse(x.1.0));
        let n = v.len();
        add("busy-folders", "Folders in most recent work", format!("Touched by at least a third of the last {} commits.", recent.len()), format!("{n} folders"), v.into_iter().take(8).map(|(k, x)| json!({"dir": k, "oid": oid_of(&ix, x.1), "value": format!("{} of {} commits", x.0, recent.len())})).collect());
    }
    // Unusually large commits.
    let mut sizes: Vec<u64> = real.iter().map(|&s| ix.commits[s as usize].adds as u64 + ix.commits[s as usize].dels as u64).collect(); sizes.sort_unstable();
    let median = sizes.get(sizes.len() / 2).copied().unwrap_or(0);
    let limit = (median * 10).max(500);
    let mut big: Vec<u32> = real.iter().copied().filter(|&s| ix.commits[s as usize].adds as u64 + ix.commits[s as usize].dels as u64 > limit).collect();
    big.sort_by_key(|&s| std::cmp::Reverse(ix.commits[s as usize].adds as u64 + ix.commits[s as usize].dels as u64));
    let rows = commit_rows(app, id, &ix, &big.iter().take(8).copied().collect::<Vec<_>>(), false)?;
    add("large-commits", "Very large commits", format!("More than {limit} changed lines. The median here is {median}."), format!("{} commits", big.len()), rows.iter().map(|r| json!({"oid": r["oid"], "label": r["summary"], "value": format!("{} lines in {} files", r["adds"].as_u64().unwrap_or(0) + r["dels"].as_u64().unwrap_or(0), r["files"])})).collect());
    // Knowledge held by one person.
    let mut who: HashMap<u32, u32> = HashMap::new();
    for &s in &real { *who.entry(ix.commits[s as usize].author).or_default() += 1; }
    if let Some((a, n)) = who.iter().max_by_key(|x| x.1) { if real.len() >= 10 && *n as usize * 10 >= real.len() * 8 && who.len() > 1 {
        add("one-person", "Most work by one person", "One person wrote at least 80% of the ordinary commits.".into(), format!("{}%", *n as usize * 100 / real.len()), vec![json!({"person": ix.authors[*a as usize].1, "label": ix.authors[*a as usize].0, "value": format!("{n} of {} commits", real.len())})]);
    } }
    let b = branches(app, id)?;
    let ev = |f: &dyn Fn(&Value) -> bool, v: &dyn Fn(&Value) -> String| b["branches"].as_array().into_iter().flatten().filter(|x| f(x)).take(10).map(|x| json!({"label": x["name"], "oid": x["oid"], "value": v(x)})).collect::<Vec<_>>();
    let open = |x: &Value| x["ahead"].as_u64().unwrap_or(0) > 0 && x["head"] != true;
    let lived = |x: &Value| (x["time"].as_i64().unwrap_or(0) - x["fork_time"].as_i64().unwrap_or(i64::MAX / 2)) / 86400;
    let l = ev(&|x| open(x) && lived(x) > 30, &|x| format!("{} days since it forked, {} commits ahead", lived(x), x["ahead"]));
    add("long-branches", "Long-lived branches", "Not merged, with work spread over more than 30 days since the fork.".into(), format!("{} branches", l.len()), l);
    let l = ev(&|x| x["state"] == "stale", &|x| format!("last commit {} days before the newest one", x["age_days"]));
    add("stale-branches", "Quiet branches", "Not merged, and silent for the last 90 days of this history.".into(), format!("{} branches", l.len()), l);
    // Days far busier than usual.
    let mut days: BTreeMap<String, (u32, u32)> = BTreeMap::new();
    for &s in &real { let c = &ix.commits[s as usize]; let d = days.entry(day(c.at, c.atz)).or_insert((0, s)); d.0 += 1; }
    if days.len() >= 8 {
        let m = real.len() as f64 / days.len() as f64;
        let sd = (days.values().map(|d| (d.0 as f64 - m).powi(2)).sum::<f64>() / days.len() as f64).sqrt();
        let lim = m + 3.0 * sd;
        let v: Vec<_> = days.iter().filter(|d| d.1.0 as f64 > lim).map(|(k, d)| json!({"day": k, "label": k, "oid": oid_of(&ix, d.1), "value": format!("{} commits", d.0)})).collect();
        add("bursts", "Unusually busy days", format!("More than three standard deviations above the {m:.1} commits of an average active day."), format!("{} days", v.len()), v);
    }
    let mut heavy: Vec<_> = present.iter().filter(|f| *f.1 > 1 << 20).collect(); heavy.sort_by_key(|f| std::cmp::Reverse(*f.1));
    add("heavy-files", "Large files in Git", "Larger than 1 MB at HEAD. Every version stays in the history.".into(), format!("{} files", heavy.len()), heavy.iter().take(10).map(|f| json!({"path": f.0, "value": format!("{:.1} MB", *f.1 as f64 / 1048576.0)})).collect());
    // State of the data itself.
    let hurt: Vec<(String, String, String)> = app.db.get()?.prepare("SELECT c.oid, c.message, d.note FROM damage d JOIN commits c ON c.id=d.commit_id WHERE c.repo=?1 ORDER BY c.seq DESC")?.query_map([id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?.collect::<rusqlite::Result<_>>()?;
    add("damage", "Missing objects", "Commits that refer to objects this repository does not have or cannot read. Their counts are incomplete.".into(), format!("{} commits", hurt.len()), hurt.iter().take(12).map(|h| json!({"oid": h.0, "label": h.1.lines().next().unwrap_or(""), "value": h.2})).collect());
    let tips = crate::indexer::tips(&repo)?;
    let missing = tips.iter().filter(|o| repo.find_commit(**o).and_then(|c| c.tree()).is_err()).count();
    let holes = ix.commits.iter().filter(|c| c.parents.len() < c.parent_count).count();
    let old: String = app.db.get()?.query_row("SELECT tips FROM repos WHERE id=?1", [id], |r| r.get(0))?;
    let fresh = serde_json::to_string(&tips.iter().map(|o| o.to_string()).collect::<Vec<_>>())? == old;
    Ok(json!({"signals": sig, "checks": [
        {"label": "Index matches the repository", "ok": fresh, "note": if fresh { "Every branch and tag is read." } else { "The repository has moved on. Refresh to read the new commits." }},
        {"label": "Complete history", "ok": !repo.is_shallow() && holes == 0, "note": if repo.is_shallow() { "This is a shallow clone. Older commits are missing." } else if holes > 0 { "Some parent commits are missing." } else { "Every parent commit is present." }},
        {"label": "Files of every commit can be read", "ok": hurt.is_empty(), "note": if hurt.is_empty() { "Nothing was missing while reading.".to_string() } else { format!("{} commits refer to missing objects, so their figures are incomplete. Run git fsck in the source repository.", hurt.len()) }},
        {"label": "Branch and tag objects can be read", "ok": missing == 0, "note": if missing == 0 { "All tips open." } else { "Some tips cannot be opened. Run git fsck in the source repository." }},
        {"label": "HEAD is on a branch", "ok": !repo.head_detached().unwrap_or(false), "note": if repo.head_detached().unwrap_or(false) { "HEAD is detached. New commits would belong to no branch." } else { "" }}]}))
}

// ---------- two repositories ----------

pub fn pair(app: &App, a: &str, b: &str) -> Result<Value> {
    if a == b { return Err(AppError::bad("Choose two different repositories.")); }
    struct One { ix: Arc<Index>, files: HashMap<String, Oid>, v: Value }
    let one = |id: &str| -> Result<One> {
        let (row, ix, repo) = (app.repo_row(id)?, app.index(id)?, app.open_repo(id)?);
        if ix.is_empty() { return Err(AppError::bad(format!("{} has no commits yet.", row.name))); }
        let head = repo.find_commit(ix.commits[head_seq(&repo, &ix)? as usize].oid)?;
        let mut files = HashMap::new();
        head.tree()?.walk(git2::TreeWalkMode::PreOrder, |d, e| { if e.kind() == Some(git2::ObjectType::Blob) { files.insert(format!("{d}{}", String::from_utf8_lossy(e.name_bytes())), e.id()); } git2::TreeWalkResult::Ok })?;
        let (mut months, mut ext, mut top) = (BTreeMap::<String, u32>::new(), HashMap::<String, u32>::new(), BTreeMap::<String, u32>::new());
        for c in &ix.commits { *months.entry(day(c.at, c.atz).get(..7).unwrap_or("").into()).or_default() += 1; }
        for p in files.keys() { let n = p.rsplit('/').next().unwrap_or(""); *ext.entry(n.rfind('.').filter(|i| *i > 0).map(|i| n[i..].to_lowercase()).unwrap_or_else(|| "no extension".into())).or_default() += 1; *top.entry(p.split_once('/').map(|x| x.0.to_string()).unwrap_or_default()).or_default() += 1; }
        let mut ext: Vec<_> = ext.into_iter().collect(); ext.sort_by_key(|e| (std::cmp::Reverse(e.1), e.0.clone()));
        let refs = gitops::refs(&repo)?;
        let k = |k: &str| refs["refs"].as_array().map(|r| r.iter().filter(|r| r["kind"] == k).count()).unwrap_or(0);
        let v = json!({"id": id, "name": row.name, "commits": ix.len(), "merges": ix.commits.iter().filter(|c| c.parent_count > 1).count(), "files": files.len(), "branches": k("branch"), "remote_branches": k("remote"), "tags": k("tag"), "people": ix.authors.iter().map(|a| json!([a.0, a.1])).collect::<Vec<_>>(),
            "first": ix.commits.iter().map(|c| c.at).min(), "last": ix.commits.iter().map(|c| c.at).max(), "months": months.into_iter().collect::<Vec<_>>(), "ext": ext.into_iter().take(12).collect::<Vec<_>>(), "folders": top});
        Ok(One { ix, files, v })
    };
    let (x, y) = (one(a)?, one(b)?);
    let same: Vec<&String> = { let mut v: Vec<_> = x.files.keys().filter(|p| y.files.contains_key(*p)).collect(); v.sort(); v };
    let equal = same.iter().filter(|p| x.files[**p] == y.files[**p]).count();
    let by: HashMap<Oid, &String> = y.files.iter().map(|(p, o)| (*o, p)).collect();
    let empty = Oid::from_str("e69de29bb2d1d6434b8b29ae775ad8c2e48c5391")?;
    let mut moved: Vec<_> = x.files.iter().filter(|(p, o)| **o != empty && !y.files.contains_key(*p) && by.contains_key(o)).map(|(p, o)| json!([p, by[o]])).collect(); moved.sort_by_key(|m| m[0].to_string());
    let shared = x.ix.commits.iter().filter(|c| y.ix.by_oid.contains_key(&c.oid)).count();
    let mails: HashSet<&str> = y.ix.authors.iter().map(|a| a.1.as_str()).collect();
    let union = x.files.len() + y.files.len() - same.len();
    Ok(json!({"a": x.v, "b": y.v, "shared_commits": shared, "same_paths": same.len(), "identical": equal, "similarity": if union == 0 { 0.0 } else { same.len() as f64 / union as f64 },
        "paths": same.iter().take(500).map(|p| json!([p, x.files[*p] == y.files[*p]])).collect::<Vec<_>>(), "moved": moved.iter().take(200).collect::<Vec<_>>(), "moved_total": moved.len(), "people": x.ix.authors.iter().filter(|a| mails.contains(a.1.as_str())).map(|a| &a.0).collect::<Vec<_>>()}))
}

// ---------- the library page ----------

pub fn card(app: &App, id: &str) -> Result<Value> {
    let ix = app.index(id)?;
    let repo = app.open_repo(id)?;
    let refs = gitops::refs(&repo)?;
    let k = |k: &str| refs["refs"].as_array().map(|r| r.iter().filter(|r| r["kind"] == k).count()).unwrap_or(0);
    // The history cut into 48 equal stretches of time.
    let (lo, hi) = (ix.commits.iter().map(|c| c.at).min().unwrap_or(0), ix.commits.iter().map(|c| c.at).max().unwrap_or(0));
    let mut bins = vec![0u32; 48];
    for c in &ix.commits { bins[((c.at - lo) as f64 / ((hi - lo).max(1)) as f64 * 47.0) as usize] += 1; }
    let last = (0..ix.len() as u32).max_by_key(|&s| (ix.commits[s as usize].ct, s));
    let tips = crate::indexer::tips(&repo)?.iter().map(|o| o.to_string()).collect::<Vec<_>>();
    let old: String = app.db.get()?.query_row("SELECT tips FROM repos WHERE id=?1", [id], |r| r.get(0))?;
    Ok(json!({"commits": ix.len(), "branches": k("branch"), "remote_branches": k("remote"), "tags": k("tag"), "people": ix.authors.len(), "first": lo, "last": hi, "bins": bins, "latest": last.map(|s| commit_rows(app, id, &ix, &[s], false)).transpose()?.and_then(|mut v| v.pop()),
        "shallow": repo.is_shallow(), "detached": repo.head_detached().unwrap_or(false), "bare": repo.is_bare(), "stale": serde_json::to_string(&tips)? != old}))
}

// ---------- saved positions, investigations, storyboards ----------

#[derive(Deserialize)]
pub struct Save { pub id: Option<String>, pub kind: String, pub name: String, pub data: Value }
pub fn saved(app: &App, repo: &str) -> Result<Value> {
    app.repo_row(repo)?;
    let db = app.db.get()?;
    let v: Vec<Value> = db.prepare("SELECT id, kind, name, data, created, updated FROM saved WHERE repo=?1 ORDER BY updated DESC, rowid DESC LIMIT 1000")?
        .query_map([repo], |r| Ok(json!({"id": r.get::<_, String>(0)?, "kind": r.get::<_, String>(1)?, "name": r.get::<_, String>(2)?, "data": serde_json::from_str::<Value>(&r.get::<_, String>(3)?).unwrap_or(Value::Null), "created": r.get::<_, i64>(4)?, "updated": r.get::<_, i64>(5)?})))?.collect::<rusqlite::Result<_>>()?;
    Ok(json!(v))
}
pub fn save(app: &App, repo: &str, s: Save) -> Result<Value> {
    app.repo_row(repo)?;
    let (name, data) = (s.name.trim().to_string(), s.data.to_string());
    if !matches!(s.kind.as_str(), "bookmark" | "investigation" | "storyboard") { return Err(AppError::bad("Unknown kind of saved item.")); }
    if name.is_empty() || name.chars().count() > 160 { return Err(AppError::bad("Give it a name of up to 160 characters.")); }
    if data.len() > 200_000 { return Err(AppError::bad("This is too large to save. Shorten the notes or remove some items.")); }
    // Online, the visitor's browser keeps it.
    if app.cfg.online { return Ok(json!({"id": crate::registry::random_id(), "kind": s.kind, "name": name, "data": s.data, "updated": crate::db::now()})); }
    let (db, now) = (app.db.get()?, crate::db::now());
    let id = match s.id {
        Some(i) => { if db.execute("UPDATE saved SET name=?3, data=?4, updated=?5 WHERE id=?1 AND repo=?2 AND kind=?6", params![i, repo, name, data, now, s.kind])? != 1 { return Err(AppError::missing("This item was removed in the meantime.").hint("Save it again as a new one.")); } i }
        None => { let i = crate::registry::random_id(); db.execute("INSERT INTO saved VALUES(?1,?2,?3,?4,?5,?6,?6)", params![i, repo, s.kind, name, data, now])?; i }
    };
    Ok(json!({"id": id, "kind": s.kind, "name": name, "data": s.data, "updated": now}))
}
pub fn unsave(app: &App, repo: &str, id: &str) -> Result<Value> {
    if app.db.get()?.execute("DELETE FROM saved WHERE id=?1 AND repo=?2", [id, repo])? != 1 { return Err(AppError::missing("This item was already removed.")); }
    Ok(json!({"removed": true}))
}

// ---------- storage ----------

fn size(p: &std::path::Path, budget: &mut u32) -> u64 {
    std::fs::read_dir(p).into_iter().flatten().flatten().map(|e| { if *budget == 0 { return 0; } *budget -= 1; match e.metadata() { Ok(m) if m.is_dir() => size(&e.path(), budget), Ok(m) => m.len(), Err(_) => 0 } }).sum()
}
pub fn storage(app: &App) -> Result<Value> {
    let f = |n: &str| std::fs::metadata(app.cfg.data_dir.join(n)).map(|m| m.len()).unwrap_or(0);
    let mut left = 200_000;
    Ok(json!({"index": f("gittimemachine.db") + f("gittimemachine.db-wal"), "clones": size(&app.cfg.clones_dir(), &mut left), "recovered": size(&app.cfg.recovered_dir, &mut left), "partial": left == 0, "loaded": app.indexes.lock().unwrap().len()}))
}
/// Frees memory and compacts the database. Repositories, notes and logs stay.
pub fn clear_cache(app: &App) -> Result<Value> {
    app.indexes.lock().unwrap().clear();
    app.db.get()?.execute_batch("PRAGMA wal_checkpoint(TRUNCATE); VACUUM;")?;
    storage(app)
}
/// Forgets everything read from Git so that the next refresh starts from nothing.
pub fn reset_index(app: &App, id: &str) -> Result<()> {
    if app.jobs.for_repo(id).is_some() { return Err(AppError::conflict("This repository is being read right now.").hint("Wait until it finishes, or cancel it.")); }
    app.repo_row(id)?;
    let mut db = app.db.get()?;
    let tx = db.transaction()?;
    tx.execute("DELETE FROM commits WHERE repo=?1", [id])?;
    tx.execute("UPDATE repos SET tips='[]' WHERE id=?1", [id])?;
    tx.commit()?;
    app.indexes.lock().unwrap().remove(id);
    Ok(())
}

