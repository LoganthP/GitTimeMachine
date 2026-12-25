use crate::error::Result;
use std::{env, path::PathBuf};

#[derive(Clone, Debug)]
pub struct Config {
    pub bind: String,
    pub repos_dir: PathBuf,
    pub data_dir: PathBuf,
    pub recovered_dir: PathBuf,
    pub web_dir: PathBuf,
    pub sample_bundle: PathBuf,
    pub allow_worktree_restore: bool,
    pub allow_clone: bool,
    pub trusted_git_hosts: Vec<String>,
    pub allowed_hosts: Vec<String>,
    pub upstream_proxy: Option<String>,
    pub max_clone_mb: u64,
    pub max_upload_mb: u64,
    pub max_recover_mb: u64,
    pub rate_per_10s: u32,
    /// For a host without a lasting disk and with many visitors. See `visitors`.
    pub online: bool,
    /// For a public demo: everything can be looked at, nothing can be added, changed or written.
    pub read_only: bool,
}

fn var(k: &str, d: &str) -> String { env::var(k).ok().filter(|v| !v.trim().is_empty()).unwrap_or_else(|| d.into()) }
fn flag(k: &str, d: bool) -> bool { matches!(var(k, if d { "true" } else { "false" }).to_lowercase().as_str(), "1" | "true" | "yes" | "on") }
fn num(k: &str, d: u64) -> u64 { var(k, "").parse().unwrap_or(d) }
fn list(k: &str, d: &str) -> Vec<String> {
    var(k, d).split(',').map(|s| s.trim().to_lowercase()).filter(|s| !s.is_empty()).collect()
}

impl Config {
    pub fn from_env() -> Self {
        Config {
            bind: var("GTM_BIND", "127.0.0.1:8083"),
            repos_dir: var("GTM_REPOS_DIR", "/repos").into(),
            data_dir: var("GTM_DATA_DIR", "/data").into(),
            recovered_dir: var("GTM_RECOVERED_DIR", "/recovered").into(),
            web_dir: var("GTM_WEB_DIR", "/app/web").into(),
            sample_bundle: var("GTM_SAMPLE_BUNDLE", "/app/sample/orrery-sample.bundle").into(),
            allow_worktree_restore: flag("GTM_ALLOW_WORKTREE_RESTORE", false),
            allow_clone: flag("GTM_ALLOW_CLONE", true),
            trusted_git_hosts: list("GTM_TRUSTED_GIT_HOSTS", ""),
            allowed_hosts: list("GTM_ALLOWED_HOSTS", "localhost,127.0.0.1,[::1]"),
            upstream_proxy: Some(var("GTM_UPSTREAM_PROXY", "")).filter(|s| !s.is_empty()),
            max_clone_mb: num("GTM_MAX_CLONE_MB", 2048),
            max_upload_mb: num("GTM_MAX_UPLOAD_MB", 512),
            max_recover_mb: num("GTM_MAX_RECOVER_MB", 256),
            rate_per_10s: num("GTM_RATE_LIMIT_PER_10S", 600) as u32,
            online: flag("GTM_ONLINE", false),
            read_only: flag("GTM_READ_ONLY", false),
        }
    }

    pub fn clones_dir(&self) -> PathBuf { self.data_dir.join("clones") }
    pub fn tmp_dir(&self) -> PathBuf { self.data_dir.join("tmp") }

    pub fn prepare(&self) -> Result<()> {
        for d in [&self.data_dir, &self.clones_dir(), &self.tmp_dir(), &self.recovered_dir] {
            std::fs::create_dir_all(d)?;
        }
        // Leftovers from interrupted uploads.
        for e in std::fs::read_dir(self.tmp_dir())?.flatten() {
            let _ = std::fs::remove_file(e.path());
        }
        Ok(())
    }
}
