//! Getting repositories in: clone, fetch, Git bundle, bundled sample, and ZIP inspection.
use crate::{error::{AppError, Result}, gitops, indexer, jobs::{cancelled, Job}, netguard, registry::RepoRow, App, Shared};
use git2::{build::{CheckoutBuilder, RepoBuilder}, AutotagOption, Cred, CredentialType, FetchOptions, ProxyOptions, RemoteCallbacks, RemoteRedirect, Repository};
use serde::Deserialize;
use std::{io::{BufRead, BufReader, Read, Write}, path::{Path, PathBuf}, sync::{atomic::Ordering::Relaxed, Arc}};
use zeroize::Zeroizing;

#[derive(Default, Deserialize)]
pub struct Creds { #[serde(default)] pub username: Option<String>, #[serde(default)] pub token: Option<Zeroizing<String>> }

fn fetch_options<'a>(app: &'a App, job: &'a Job, creds: &'a Creds, host: &'a str, proxy: &str) -> FetchOptions<'a> {
    let mut cb = RemoteCallbacks::new();
    let mut tries = 0;
    cb.credentials(move |url, _, kinds| {
        tries += 1;
        let same_host = url::Url::parse(url).ok().and_then(|u| u.host_str().map(|h| h.eq_ignore_ascii_case(host))).unwrap_or(false);
        match &creds.token {
            // Offered once, and only to the server the person typed, never to a redirect target.
            Some(t) if tries == 1 && same_host && kinds.contains(CredentialType::USER_PASS_PLAINTEXT) => {
                let user = creds.username.as_deref().filter(|u| !u.is_empty()).unwrap_or("x-access-token");
                Cred::userpass_plaintext(user, t)
            }
            _ => Err(git2::Error::new(git2::ErrorCode::Auth, git2::ErrorClass::Http, "authentication required")),
        }
    });
    let cap = app.cfg.max_clone_mb * 1024 * 1024;
    cb.transfer_progress(move |p| {
        job.total.store(p.total_objects() as u64, Relaxed);
        job.done.store(p.received_objects() as u64, Relaxed);
        !job.cancelled() && (p.received_bytes() as u64) < cap
    });
    cb.sideband_progress(move |_| !job.cancelled());
    let mut po = ProxyOptions::new();
    po.url(proxy);
    let mut fo = FetchOptions::new();
    fo.remote_callbacks(cb).proxy_options(po).follow_redirects(RemoteRedirect::Initial).download_tags(AutotagOption::All);
    fo
}

fn explain(app: &App, job: &Job, e: git2::Error, guard: &netguard::Guard) -> AppError {
    if let Some(r) = guard.refused.lock().unwrap().take() { return r; }
    if job.cancelled() { return cancelled(); }
    if e.code() == git2::ErrorCode::User { return AppError::bad(format!("The repository is larger than the {} MB limit.", app.cfg.max_clone_mb)).hint("Raise GTM_MAX_CLONE_MB, or clone it yourself and mount the folder."); }
    let m = e.message();
    if e.code() == git2::ErrorCode::Auth || m.contains("401") || m.contains("403") || m.contains("404") {
        return AppError::denied("The server refused access, or the repository does not exist.").hint("Check the address. For a private repository, enter a user name and an access token with read permission.");
    }
    if matches!(e.class(), git2::ErrorClass::Net | git2::ErrorClass::Http | git2::ErrorClass::Ssl | git2::ErrorClass::Os) {
        tracing::warn!(error = %crate::error::redact(m), "remote connection failed");
        return AppError::new(axum::http::StatusCode::BAD_GATEWAY, "network", "The connection to the Git server failed, or the server sent it to an address that is not allowed.")
            .hint("Check the address and your internet connection. If the project has moved, use its new address.");
    }
    let mut a: AppError = e.into();
    a.hint = Some("Check the address and your internet connection, then try again.".into());
    a
}

pub async fn clone(app: &Shared, url: &str, creds: Creds) -> Result<Arc<Job>> {
    if !app.cfg.allow_clone { return Err(AppError::denied("Cloning is switched off on this server.").hint("Set GTM_ALLOW_CLONE=true to allow it.")); }
    let r = netguard::check_url(&app.cfg, url)?;
    let guard = netguard::start(&app.cfg).await?;
    let job = app.jobs.start("clone", None);
    let (a, j) = (app.clone(), job.clone());
    tokio::task::spawn_blocking(move || {
        let res = (|| {
            j.phase("Downloading objects", 0);
            let dest = managed_dir(&a, &r.name);
            let mut co = CheckoutBuilder::new();
            co.disable_filters(false);
            let got = RepoBuilder::new().fetch_options(fetch_options(&a, &j, &creds, &r.host, &guard.url)).with_checkout(co).clone(&r.url, &dest);
            if let Err(e) = got { let _ = std::fs::remove_dir_all(&dest); return Err(explain(&a, &j, e, &guard)); }
            drop(got);
            let row = a.register_path(&dest, "cloned", Some(&r.name), Some(&r.url))?;
            j.set_repo(&row.id);
            indexer::run(&a, &row.id, &j)
        })();
        drop(creds);
        j.finish(res);
    });
    Ok(job)
}

/// Fetches new commits for a repository this server cloned. Local branches are only fast-forwarded in
/// the index (through the remote-tracking refs); the working files are left alone.
pub async fn fetch(app: &Shared, row: RepoRow, creds: Creds) -> Result<Arc<Job>> {
    let url = row.origin.clone().filter(|_| row.source == "cloned").ok_or_else(|| AppError::bad("Only repositories cloned here can be updated from their server.").hint("Run `git fetch` in the mounted repository, then refresh."))?;
    if let Some(j) = app.jobs.for_repo(&row.id) { return Ok(j); }
    let r = netguard::check_url(&app.cfg, &url)?;
    let guard = netguard::start(&app.cfg).await?;
    let job = app.jobs.start("fetch", Some(row.id.clone()));
    let (a, j) = (app.clone(), job.clone());
    tokio::task::spawn_blocking(move || {
        let res = (|| {
            j.phase("Fetching new commits", 0);
            let repo = a.open_repo(&row.id)?;
            repo.remote_anonymous(&r.url)?
                .fetch(&["refs/heads/*:refs/remotes/origin/*"], Some(&mut fetch_options(&a, &j, &creds, &r.host, &guard.url)), None)
                .map_err(|e| explain(&a, &j, e, &guard))?;
            indexer::run(&a, &row.id, &j)
        })();
        drop(creds);
        j.finish(res);
    });
    Ok(job)
}

fn managed_dir(app: &App, name: &str) -> PathBuf {
    app.cfg.clones_dir().join(format!("{name}-{}", &crate::registry::random_id()[..6]))
}

fn safe_name(n: &str) -> String {
    let stem = Path::new(n).file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    let s: String = stem.chars().filter(|c| c.is_alphanumeric() || "-_. ".contains(*c)).take(60).collect();
    let s = s.trim_matches(['.', ' ']).to_string();
    if s.is_empty() { "imported".into() } else { s }
}

pub fn sample(app: &App) -> Result<RepoRow> {
    if let Some(r) = app.repos()?.into_iter().find(|r| r.source == "sample") { return Ok(r); }
    if !app.cfg.sample_bundle.is_file() { return Err(AppError::missing("The sample repository is not included in this installation.")); }
    import_bundle(app, &app.cfg.sample_bundle, "Orrery (sample data)", "sample")
}

pub fn upload(app: &App, file: &Path, name: &str) -> Result<RepoRow> {
    let mut magic = [0u8; 16];
    let n = std::fs::File::open(file)?.read(&mut magic)?;
    if magic[..n].starts_with(b"PK\x03\x04") { return Err(inspect_zip(file)); }
    if !magic[..n].starts_with(b"# v2 git bundle") && !magic[..n].starts_with(b"# v3 git bundle") {
        return Err(AppError::bad("This file is not a Git bundle.").hint("Create one with: git bundle create project.bundle --all"));
    }
    import_bundle(app, file, &safe_name(name), "bundle")
}

/// A source archive has no history. Say exactly what was found instead of inventing commits.
fn inspect_zip(file: &Path) -> AppError {
    let Ok(z) = std::fs::File::open(file).map_err(|_| ()).and_then(|f| zip::ZipArchive::new(f).map_err(|_| ())) else {
        return AppError::bad("This ZIP file is damaged and could not be read.");
    };
    let files = z.file_names().filter(|n| !n.ends_with('/')).count();
    let has_git = z.file_names().any(|n| n.starts_with(".git/") || n.contains("/.git/"));
    if has_git {
        AppError::bad(format!("This ZIP holds {files} files, including a .git folder with history."))
            .hint("Unzip it into your mounted repositories folder, then choose Rescan. ZIP files are not unpacked here.")
    } else {
        AppError::bad(format!("This ZIP is a source snapshot: {files} files and no .git folder, so it has no commits, authors, branches or deleted files to show."))
            .hint("Clone the project instead, or create a bundle from the original repository with: git bundle create project.bundle --all")
    }
}

/// Unpacks a Git bundle: a list of refs followed by a pack file.
fn import_bundle(app: &App, file: &Path, name: &str, source: &str) -> Result<RepoRow> {
    let mut r = BufReader::new(std::fs::File::open(file)?);
    let broken = || AppError::bad("This bundle is damaged or uses an unsupported format.");
    let mut refs: Vec<(git2::Oid, String)> = vec![];
    let mut first = true;
    loop {
        let mut line = String::new();
        if r.by_ref().take(5000).read_line(&mut line).map_err(|_| broken())? == 0 || refs.len() > 100_000 { return Err(broken()); }
        let l = line.trim_end_matches('\n');
        if std::mem::take(&mut first) { continue; }
        if l.is_empty() { break; }
        if l.starts_with('-') {
            return Err(AppError::bad("This bundle holds only part of the history and needs commits that are not in it.").hint("Create a complete bundle with: git bundle create project.bundle --all"));
        }
        if let Some(cap) = l.strip_prefix('@') { if cap == "object-format=sha1" { continue; } return Err(broken().hint(format!("Unsupported bundle capability: {cap}"))); }
        let (o, n) = l.split_once(' ').ok_or_else(broken)?;
        refs.push((git2::Oid::from_str(o).map_err(|_| broken())?, n.to_string()));
    }
    let dest = managed_dir(app, name);
    let res = (|| {
        let repo = Repository::init_bare(&dest)?;
        {
            let odb = repo.odb()?;
            let mut w = odb.packwriter()?;
            let mut buf = vec![0; 1 << 16];
            loop {
                let n = r.read(&mut buf)?;
                if n == 0 { break; }
                w.write_all(&buf[..n]).map_err(|_| broken())?;
            }
            w.commit().map_err(|_| broken())?;
        }
        let head = refs.iter().find(|(_, n)| n == "HEAD").map(|(o, _)| *o);
        for (o, n) in &refs {
            if n.starts_with("refs/") && git2::Reference::is_valid_name(n) { repo.reference(n, *o, false, "bundle import")?; }
        }
        let branches: Vec<_> = refs.iter().filter(|(_, n)| n.starts_with("refs/heads/")).collect();
        let pick = head.and_then(|h| branches.iter().filter(|(o, _)| *o == h).min_by_key(|(_, n)| !matches!(n.as_str(), "refs/heads/main" | "refs/heads/master")))
            .or_else(|| branches.iter().find(|(_, n)| n == "refs/heads/main" || n == "refs/heads/master"));
        match (pick, head) {
            (Some((_, n)), _) => repo.set_head(n)?,
            (None, Some(h)) => repo.set_head_detached(h)?,
            _ => {}
        }
        if gitops::refs(&repo)?["refs"].as_array().is_none_or(|a| a.is_empty()) && head.is_none() { return Err(AppError::bad("This bundle contains no branches or tags.")); }
        Ok(())
    })();
    if let Err(e) = res { let _ = std::fs::remove_dir_all(&dest); return Err(e); }
    app.register_path(&dest, source, Some(name), None)
}
