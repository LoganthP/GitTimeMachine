//! Compact in-memory view of an indexed repository: commit graph, lanes and file events.
use crate::error::{AppError, Result};
use git2::Oid;
use std::{collections::{HashMap, HashSet, VecDeque}, sync::{Arc, Mutex}};

pub const NONE: u32 = u32::MAX;

pub struct CommitLite {
    pub oid: Oid, pub parents: Vec<u32>, pub parent_count: usize, pub at: i64, pub atz: i32, pub ct: i64,
    pub author: u32, pub files: u32, pub adds: u32, pub dels: u32,
}
#[derive(Clone, Copy)]
pub struct Event { pub path: u32, pub old: u32, pub status: char, pub adds: u32, pub dels: u32, pub bin: bool }

/// Rows count from the newest commit. `via` is the lane the line runs in between the two commits.
#[derive(Clone, Copy, serde::Serialize)]
pub struct Edge { pub from: u32, pub to: u32, pub via: u32, pub first: bool }

pub struct Index {
    pub version: i64,
    pub commits: Vec<CommitLite>,
    pub by_oid: HashMap<Oid, u32>,
    pub authors: Vec<(String, String)>,
    pub paths: Vec<String>,
    pub path_ids: HashMap<String, u32>,
    events: Vec<Event>,
    starts: Vec<u32>,
    pub lanes: Vec<u32>,
    pub edges: Vec<Edge>,
    pub lane_count: u32,
    reach: Mutex<VecDeque<(u32, Arc<Vec<bool>>)>>,
    pub sizes: Mutex<HashMap<Oid, u64>>,
    pub overview: Mutex<Option<(Oid, serde_json::Value)>>,
    pub deps: Mutex<HashMap<Oid, Arc<crate::deps::Graph>>>,
    pub raw_deps: Mutex<HashMap<Oid, crate::deps::Raw>>,
    /// Finished answers that depend only on this version of the index.
    pub answers: Mutex<HashMap<String, Arc<serde_json::Value>>>,
}

impl Index {
    pub fn load(db: &rusqlite::Connection, id: &str, version: i64) -> Result<Index> {
        let mut commits: Vec<CommitLite> = vec![];
        let mut by_oid = HashMap::new();
        let (mut authors, mut author_ids) = (vec![], HashMap::<String, u32>::new());
        // Identities that the person joined in Settings. The commits themselves keep their recorded author.
        let alias: HashMap<String, (String, String)> = db.prepare("SELECT key, person, name FROM identities WHERE repo=?1")?.query_map([id], |r| Ok((r.get(0)?, (r.get(1)?, r.get(2)?))))?.collect::<rusqlite::Result<_>>()?;
        let mut rowids = HashMap::new();
        let mut st = db.prepare("SELECT id,oid,parents,an,ae,at,atz,ct,files,adds,dels FROM commits WHERE repo=?1 AND seq IS NOT NULL ORDER BY seq")?;
        let mut rows = st.query([id])?;
        while let Some(r) = rows.next()? {
            let seq = commits.len() as u32;
            let oid = Oid::from_str(&r.get::<_, String>(1)?)?;
            let ps: String = r.get(2)?;
            let ps: Vec<&str> = ps.split(' ').filter(|s| !s.is_empty()).collect();
            let (name, email): (String, String) = (r.get(3)?, r.get(4)?);
            // One contributor per e-mail address; the most recent name wins.
            let key = if email.is_empty() { name.clone() } else { email.to_lowercase() };
            let joined = alias.get(&key);
            let key = joined.map(|j| j.0.clone()).unwrap_or(key);
            let name = joined.map(|j| j.1.clone()).unwrap_or(name);
            let author = *author_ids.entry(key.clone()).or_insert_with(|| { authors.push((name.clone(), key)); authors.len() as u32 - 1 });
            authors[author as usize].0 = name;
            rowids.insert(r.get::<_, i64>(0)?, seq);
            by_oid.insert(oid, seq);
            commits.push(CommitLite {
                oid, parent_count: ps.len(),
                parents: ps.iter().filter_map(|p| Oid::from_str(p).ok().and_then(|o| by_oid.get(&o).copied())).collect(),
                at: r.get(5)?, atz: r.get(6)?, ct: r.get(7)?, author,
                files: r.get::<_, Option<u32>>(8)?.unwrap_or(0), adds: r.get::<_, Option<u32>>(9)?.unwrap_or(0), dels: r.get::<_, Option<u32>>(10)?.unwrap_or(0),
            });
        }
        let (mut paths, mut path_ids) = (Vec::<String>::new(), HashMap::<String, u32>::new());
        let mut intern = |s: String| *path_ids.entry(s).or_insert_with_key(|k| { paths.push(k.clone()); paths.len() as u32 - 1 });
        let mut per: Vec<Vec<Event>> = (0..commits.len()).map(|_| vec![]).collect();
        let mut st = db.prepare("SELECT c.id, h.path, h.old_path, h.status, h.adds, h.dels, h.bin FROM changes h JOIN commits c ON c.id=h.commit_id WHERE c.repo=?1")?;
        let mut rows = st.query([id])?;
        while let Some(r) = rows.next()? {
            let Some(&seq) = rowids.get(&r.get::<_, i64>(0)?) else { continue };
            let old = r.get::<_, Option<String>>(2)?.map(&mut intern).unwrap_or(NONE);
            per[seq as usize].push(Event { path: intern(r.get(1)?), old, status: r.get::<_, String>(3)?.chars().next().unwrap_or('M'), adds: r.get(4)?, dels: r.get(5)?, bin: r.get(6)? });
        }
        let (mut events, mut starts) = (vec![], vec![0]);
        for p in per { events.extend(p); starts.push(events.len() as u32); }
        let (lanes, edges, lane_count) = layout(&commits);
        Ok(Index { version, commits, by_oid, authors, paths, path_ids, events, starts, lanes, edges, lane_count, reach: Default::default(), sizes: Default::default(), overview: Default::default(), deps: Default::default(), raw_deps: Default::default(), answers: Default::default() })
    }

    pub fn answer(&self, key: String, f: impl FnOnce() -> Result<serde_json::Value>) -> Result<serde_json::Value> {
        if let Some(v) = self.answers.lock().unwrap().get(&key) { return Ok((**v).clone()); }
        let v = f()?;
        let mut m = self.answers.lock().unwrap();
        if m.len() >= 40 { m.clear(); }
        m.insert(key, Arc::new(v.clone()));
        Ok(v)
    }
    pub fn len(&self) -> usize { self.commits.len() }
    pub fn is_empty(&self) -> bool { self.commits.is_empty() }
    pub fn events(&self, seq: u32) -> &[Event] { &self.events[self.starts[seq as usize] as usize..self.starts[seq as usize + 1] as usize] }
    pub fn row(&self, seq: u32) -> u32 { self.commits.len() as u32 - 1 - seq }
    pub fn seq(&self, oid: Oid) -> Result<u32> {
        self.by_oid.get(&oid).copied().ok_or_else(|| AppError::missing("That commit is not in the index.")
            .hint("Refresh the repository. Commits that no branch or tag reaches are not indexed."))
    }

    /// `result[seq]` is true for the commit and everything it descends from.
    pub fn ancestors(&self, seq: u32) -> Arc<Vec<bool>> {
        if let Some((_, v)) = self.reach.lock().unwrap().iter().find(|(s, _)| *s == seq) { return v.clone(); }
        let mut v = vec![false; self.len()];
        v[seq as usize] = true;
        // Parents always have a smaller seq, so one backwards pass is enough.
        for i in (0..=seq as usize).rev() { if v[i] { for &p in &self.commits[i].parents { v[p as usize] = true; } } }
        let v = Arc::new(v);
        let mut c = self.reach.lock().unwrap();
        if c.len() >= 64 { c.pop_front(); }
        c.push_back((seq, v.clone()));
        v
    }
    pub fn descendants(&self, seq: u32) -> Vec<bool> {
        let mut v = vec![false; self.len()];
        v[seq as usize] = true;
        for i in seq as usize + 1..self.len() { v[i] = self.commits[i].parents.iter().any(|&p| v[p as usize]); }
        v
    }
    pub fn first_parents(&self, seq: u32) -> Vec<u32> {
        let mut v = vec![seq];
        let mut s = seq;
        while let Some(&p) = self.commits[s as usize].parents.first() { v.push(p); s = p; }
        v
    }

    /// Changes to one file, newest first, following renames and copies backwards from `from`.
    pub fn file_history(&self, path: &str, from: u32) -> Vec<(u32, Event)> {
        let Some(&start) = self.path_ids.get(path) else { return vec![] };
        let reach = self.ancestors(from);
        let (mut cur, mut out) = (start, vec![]);
        for s in (0..=from).rev().filter(|&s| reach[s as usize]) {
            if let Some(e) = self.events(s).iter().find(|e| e.path == cur) {
                out.push((s, *e));
                if e.old != NONE && matches!(e.status, 'R' | 'C') { cur = e.old; }
            }
        }
        out
    }

    /// Newest deletion of every path that is not in `present`.
    pub fn deleted(&self, present: &HashSet<String>, scope: Option<&[bool]>) -> Vec<(u32, Event)> {
        let mut seen = HashSet::new();
        let mut out = vec![];
        for s in (0..self.len() as u32).rev().filter(|&s| scope.is_none_or(|r| r[s as usize])) {
            for e in self.events(s) {
                if e.status == 'D' && !present.contains(&self.paths[e.path as usize]) && seen.insert(e.path) { out.push((s, *e)); }
            }
        }
        out
    }
}

fn layout(c: &[CommitLite]) -> (Vec<u32>, Vec<Edge>, u32) {
    let n = c.len();
    let row = |s: u32| n as u32 - 1 - s;
    let mut lanes = vec![0; n];
    let mut active: Vec<u32> = vec![]; // lane -> seq the lane is waiting for
    let mut edges = vec![];
    for s in (0..n as u32).rev() {
        let lane = active.iter().position(|&a| a == s).or_else(|| active.iter().position(|&a| a == NONE)).unwrap_or_else(|| { active.push(NONE); active.len() - 1 });
        for a in active.iter_mut() { if *a == s { *a = NONE; } }
        lanes[s as usize] = lane as u32;
        for (k, &p) in c[s as usize].parents.iter().enumerate() {
            let via = if k == 0 { active[lane] = p; lane } else if let Some(l) = active.iter().position(|&a| a == p) { l } else {
                let l = active.iter().enumerate().position(|(i, &a)| a == NONE && i != lane).unwrap_or_else(|| { active.push(NONE); active.len() - 1 });
                active[l] = p; l
            };
            edges.push(Edge { from: row(s), to: row(p), via: via as u32, first: k == 0 });
        }
    }
    let count = lanes.iter().chain(edges.iter().map(|e| &e.via)).max().map(|m| m + 1).unwrap_or(0);
    (lanes, edges, count)
}
