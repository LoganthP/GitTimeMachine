use gtm::{api, config::Config, App};
use std::io::{Read, Write};

fn main() {
    let cfg = Config::from_env();
    if std::env::args().nth(1).as_deref() == Some("healthcheck") { std::process::exit(if healthy(&cfg.bind) { 0 } else { 1 }); }
    tracing_subscriber::fmt()
        .with_env_filter(tracing_subscriber::EnvFilter::try_from_env("GTM_LOG").unwrap_or_else(|_| "info".into()))
        .json().flatten_event(true).with_target(false).init();
    let rt = tokio::runtime::Runtime::new().expect("runtime");
    if let Err(e) = rt.block_on(serve(cfg)) { tracing::error!(error = %e, "could not start"); std::process::exit(1); }
    // Give a cancelled indexing thread a moment to commit its batch.
    rt.shutdown_timeout(std::time::Duration::from_secs(5));
}

async fn serve(cfg: Config) -> Result<(), Box<dyn std::error::Error>> {
    let bind = cfg.bind.clone();
    let app = App::new(cfg)?;
    let l = tokio::net::TcpListener::bind(&bind).await?;
    tracing::info!(bind = %bind, worktree_restore = app.cfg.allow_worktree_restore, "GitTimeMachine is listening");
    let a = app.clone();
    axum::serve(l, api::router(app)).with_graceful_shutdown(async move {
        let mut term = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()).expect("signal");
        tokio::select! { _ = term.recv() => {}, _ = tokio::signal::ctrl_c() => {} }
        tracing::info!("shutting down");
        a.jobs.cancel_all();
    }).await?;
    Ok(())
}

fn healthy(bind: &str) -> bool {
    let port = bind.rsplit(':').next().unwrap_or("8083");
    let Ok(mut s) = std::net::TcpStream::connect(format!("127.0.0.1:{port}")) else { return false };
    let _ = s.set_read_timeout(Some(std::time::Duration::from_secs(4)));
    let mut b = [0; 15];
    s.write_all(b"GET /api/health HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n").is_ok() && s.read_exact(&mut b).is_ok() && b.ends_with(b"200")|| b.starts_with(b"HTTP/1.1 200")
}
