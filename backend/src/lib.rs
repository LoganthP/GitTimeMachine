//! GitTimeMachine backend. Git access lives in `gitops`, `index` and `indexer`;
//! `api` only translates HTTP to those modules.
pub mod api;
pub mod config;
pub mod db;
pub mod deps;
pub mod error;
pub mod exports;
pub mod gitops;
pub mod index;
pub mod indexer;
pub mod ingest;
pub mod insight;
pub mod jobs;
pub mod netguard;
pub mod recovery;
pub mod registry;
pub mod scene;
pub mod security;
pub mod visitors;

use std::{collections::HashMap, sync::{Arc, Mutex}};

pub struct App {
    pub cfg: config::Config,
    pub db: db::Db,
    pub jobs: jobs::Jobs,
    pub indexes: Mutex<HashMap<String, Arc<index::Index>>>,
    pub plans: Mutex<HashMap<String, recovery::StoredPlan>>,
    pub arrivals: visitors::Arrivals,
    pub limiter: security::Limiter,
    /// Bounds concurrent blocking Git work so one client cannot starve the host.
    pub git_slots: tokio::sync::Semaphore,
}

pub type Shared = Arc<App>;

impl App {
    pub fn new(cfg: config::Config) -> error::Result<Shared> {
        cfg.prepare()?;
        gitops::init_libgit2(&cfg);
        let db = db::Db::open(&cfg.data_dir.join("gittimemachine.db"))?;
        // Indexing jobs do not survive a restart; make that visible instead of "indexing" forever.
        db.get()?.execute("UPDATE repos SET status='interrupted' WHERE status='indexing'", [])?;
        Ok(Arc::new(App {
            limiter: security::Limiter::new(cfg.rate_per_10s),
            cfg,
            db,
            jobs: Default::default(),
            arrivals: Default::default(),
            indexes: Default::default(),
            plans: Default::default(),
            git_slots: tokio::sync::Semaphore::new(12),
        }))
    }
}
