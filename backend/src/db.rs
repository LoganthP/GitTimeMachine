use crate::error::Result;
use rusqlite::Connection;
use std::{ops::{Deref, DerefMut}, path::{Path, PathBuf}, sync::Mutex, time::Duration};

/// A tiny connection pool. WAL lets readers continue while the indexer writes.
pub struct Db { path: PathBuf, pool: Mutex<Vec<Connection>> }
pub struct Conn<'a> { db: &'a Db, c: Option<Connection> }

impl Db {
    pub fn open(path: &Path) -> Result<Self> {
        let db = Db { path: path.into(), pool: Default::default() };
        db.get()?.execute_batch(SCHEMA)?;
        Ok(db)
    }
    pub fn get(&self) -> Result<Conn<'_>> {
        if let Some(c) = self.pool.lock().unwrap().pop() { return Ok(Conn { db: self, c: Some(c) }); }
        let c = Connection::open(&self.path)?;
        c.busy_timeout(Duration::from_secs(20))?;
        c.execute_batch("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA foreign_keys=ON;")?;
        Ok(Conn { db: self, c: Some(c) })
    }
}
impl Deref for Conn<'_> { type Target = Connection; fn deref(&self) -> &Connection { self.c.as_ref().unwrap() } }
impl DerefMut for Conn<'_> { fn deref_mut(&mut self) -> &mut Connection { self.c.as_mut().unwrap() } }
impl Drop for Conn<'_> {
    fn drop(&mut self) {
        let c = self.c.take().unwrap();
        let mut p = self.db.pool.lock().unwrap();
        if c.is_autocommit() && p.len() < 8 { p.push(c); }
    }
}

const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS repos(
  id TEXT PRIMARY KEY, name TEXT NOT NULL, path TEXT NOT NULL UNIQUE, source TEXT NOT NULL,
  origin TEXT, added_at INTEGER NOT NULL, opened_at INTEGER NOT NULL, indexed_at INTEGER,
  status TEXT NOT NULL, error TEXT, tips TEXT NOT NULL DEFAULT '[]', version INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS capsules(
  id TEXT PRIMARY KEY, repo TEXT NOT NULL REFERENCES repos(id) ON DELETE CASCADE,
  oid TEXT NOT NULL, at INTEGER NOT NULL, meta TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS capsule_history ON capsules(repo,at);
CREATE TABLE IF NOT EXISTS commits(
  id INTEGER PRIMARY KEY, repo TEXT NOT NULL REFERENCES repos(id) ON DELETE CASCADE,
  oid TEXT NOT NULL, seq INTEGER, parents TEXT NOT NULL,
  an TEXT NOT NULL, ae TEXT NOT NULL, at INTEGER NOT NULL, atz INTEGER NOT NULL,
  cn TEXT NOT NULL, ce TEXT NOT NULL, ct INTEGER NOT NULL, ctz INTEGER NOT NULL,
  message TEXT NOT NULL, files INTEGER, adds INTEGER, dels INTEGER, UNIQUE(repo, oid));
CREATE INDEX IF NOT EXISTS commits_seq ON commits(repo, seq);
CREATE TABLE IF NOT EXISTS changes(
  commit_id INTEGER NOT NULL REFERENCES commits(id) ON DELETE CASCADE,
  path TEXT NOT NULL, old_path TEXT, status TEXT NOT NULL,
  adds INTEGER NOT NULL, dels INTEGER NOT NULL, bin INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS changes_commit ON changes(commit_id);
CREATE TABLE IF NOT EXISTS damage(
  commit_id INTEGER PRIMARY KEY REFERENCES commits(id) ON DELETE CASCADE, note TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS identities(
  repo TEXT NOT NULL REFERENCES repos(id) ON DELETE CASCADE, key TEXT NOT NULL, person TEXT NOT NULL, name TEXT NOT NULL, PRIMARY KEY(repo, key));
CREATE TABLE IF NOT EXISTS saved(
  id TEXT PRIMARY KEY, repo TEXT NOT NULL REFERENCES repos(id) ON DELETE CASCADE, kind TEXT NOT NULL,
  name TEXT NOT NULL, data TEXT NOT NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS saved_repo ON saved(repo, kind, updated);
CREATE TABLE IF NOT EXISTS recovery_log(
  id INTEGER PRIMARY KEY, at INTEGER NOT NULL, repo TEXT NOT NULL, repo_name TEXT NOT NULL,
  commit_oid TEXT NOT NULL, path TEXT NOT NULL, destination TEXT NOT NULL, kind TEXT NOT NULL,
  action TEXT NOT NULL, outcome TEXT NOT NULL, detail TEXT, blob TEXT, sha256 TEXT, size INTEGER, backup TEXT);
";

pub fn now() -> i64 { chrono::Utc::now().timestamp() }
