use crate::{error::AppError, Shared};
use axum::{extract::{Request, State}, http::{header, HeaderValue, Method}, middleware::Next, response::{IntoResponse, Response}};
use std::{sync::Mutex, time::Instant};

/// Token bucket shared by all callers: the service is single-user and local.
pub struct Limiter { rate: f64, state: Mutex<(f64, Instant)> }
impl Limiter {
    pub fn new(per_10s: u32) -> Self { let r = per_10s.max(10) as f64; Limiter { rate: r, state: Mutex::new((r, Instant::now())) } }
    pub fn allow(&self) -> bool {
        let mut s = self.state.lock().unwrap();
        s.0 = (s.0 + s.1.elapsed().as_secs_f64() * self.rate / 10.0).min(self.rate);
        s.1 = Instant::now();
        if s.0 < 1.0 { return false; }
        s.0 -= 1.0;
        true
    }
}

fn hostname(h: &str) -> &str { if h.starts_with('[') { h.split_inclusive(']').next().unwrap_or(h) } else { h.split(':').next().unwrap_or(h) } }

/// Host check (DNS rebinding), CSRF check for writes, rate limit, and response headers.
pub async fn guard(State(app): State<Shared>, req: Request, next: Next) -> Response {
    let api = req.uri().path().starts_with("/api/");
    let mut res = match refuse(&app, &req, api) { Some(e) => e.into_response(), None => next.run(req).await };
    let hs = res.headers_mut();
    for (k, v) in [
        ("content-security-policy", "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"),
        ("x-content-type-options", "nosniff"), ("x-frame-options", "DENY"), ("referrer-policy", "no-referrer"),
        ("cross-origin-resource-policy", "same-origin"), ("cross-origin-opener-policy", "same-origin"),
        ("permissions-policy", "camera=(), microphone=(), geolocation=()"),
    ] { hs.insert(k, HeaderValue::from_static(v)); }
    if api && !hs.contains_key(header::CACHE_CONTROL) { hs.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store")); }
    res
}

fn refuse(app: &crate::App, req: &Request, api: bool) -> Option<AppError> {
    let h = |n: header::HeaderName| req.headers().get(n).and_then(|v| v.to_str().ok()).map(str::to_lowercase);
    let host = h(header::HOST).unwrap_or_default();
    if !app.cfg.allowed_hosts.iter().any(|a| a == "*" || a == hostname(&host)) {
        return Some(AppError::denied("This host name is not allowed.").hint("Open http://localhost:8083, or add the name to GTM_ALLOWED_HOSTS."));
    }
    if !api { return None; }
    let write = !matches!(*req.method(), Method::GET | Method::HEAD);
    let behind_proxy = app.cfg.online || app.cfg.read_only;
    let foreign = !behind_proxy && h(header::ORIGIN).is_some_and(|o| o.split("://").nth(1) != Some(&host));
    if app.cfg.online && write {
        // Everything that would touch the files of the host, or change what other visitors see.
        let p = req.uri().path();
        if p == "/api/repos" || p == "/api/storage/clear" || p.starts_with("/api/recovery/") || p.ends_with("/recovery/plan") || p.ends_with("/identities") || p.ends_with("/reindex") {
            return Some(AppError::denied("This is not possible in the online version, because it has no folder of yours to write to.").hint("Use Download to save a file. Everything else works when GitTimeMachine runs on your own computer."));
        }
    }
    if app.cfg.read_only && write {
        // These two change nothing that lasts: one notes that a repository was looked at, the other counts chosen commits.
        let p = req.uri().path();
        let harmless = p.starts_with("/api/repos/") && (p.ends_with("/open") || p.ends_with("/group"));
        if !harmless { return Some(AppError::denied("This is an online demo, so nothing can be saved, added or restored here.").hint("Run GitTimeMachine on your own computer to use it with your repositories.")); }
    }
    if write && (req.headers().get("x-gtm-request").is_none() || foreign) {
        return Some(AppError::denied("This request did not come from the GitTimeMachine page.").hint("API clients must send the header X-GTM-Request: 1."));
    }
    if req.uri().path() != "/api/health" && !app.limiter.allow() {
        return Some(AppError::new(axum::http::StatusCode::TOO_MANY_REQUESTS, "rate_limited", "Too many requests in a short time.").hint("Wait a few seconds and try again."));
    }
    None
}
