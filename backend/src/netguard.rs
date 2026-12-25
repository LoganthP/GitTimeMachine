//! Network guard for remote Git servers.
//!
//! libgit2 is pointed at a private CONNECT proxy that lives only for one clone. The proxy resolves each
//! host itself, refuses private and local addresses, and connects to the address it checked. That covers
//! redirects and DNS rebinding, because every connection libgit2 makes has to pass through here.
//! TLS stays end to end between libgit2 and the Git server.
use crate::{config::Config, error::{AppError, Result}};
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use tokio::{io::{AsyncReadExt, AsyncWriteExt}, net::{TcpListener, TcpStream}, task::JoinHandle};

pub fn is_public(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(a) => {
            let o = a.octets();
            !(a.is_private() || a.is_loopback() || a.is_link_local() || a.is_multicast() || a.is_broadcast() || a.is_unspecified() || a.is_documentation()
                || o[0] == 0 || o[0] >= 240 || (o[0] == 100 && o[1] & 0xc0 == 64) || (o[0] == 198 && o[1] & 0xfe == 18) || (o[0] == 192 && o[1] == 0 && o[2] == 0))
        }
        IpAddr::V6(a) => {
            let s = a.segments();
            if let Some(v4) = a.to_ipv4() { return is_public(v4.into()); }
            if s[0] == 0x64 && s[1] == 0xff9b { return is_public(Ipv4Addr::new((s[6] >> 8) as u8, s[6] as u8, (s[7] >> 8) as u8, s[7] as u8).into()); }
            // Only global unicast, minus documentation and 6to4 space.
            s[0] & 0xe000 == 0x2000 && s[0] != 0x2002 && !(s[0] == 0x2001 && (s[1] == 0xdb8 || s[1] == 0))
        }
    }
}

pub struct Remote { pub url: String, pub host: String, pub name: String }

pub fn check_url(cfg: &Config, raw: &str) -> Result<Remote> {
    let bad = |m: &str| AppError::bad(m);
    if raw.len() > 2000 { return Err(bad("That address is too long.")); }
    let u = url::Url::parse(raw.trim()).map_err(|_| bad("That is not a valid address.").hint("Use a full address such as https://github.com/owner/project.git"))?;
    if u.scheme() != "https" {
        return Err(bad("Only https:// addresses can be cloned.").hint("The git://, ssh://, http:// and file:// protocols are switched off. For SSH-only servers, clone on your computer and mount the folder."));
    }
    if !u.username().is_empty() || u.password().is_some() {
        return Err(bad("Do not put a user name or token in the address.").hint("Use the private repository fields. They are never stored."));
    }
    if u.query().is_some() || u.fragment().is_some() { return Err(bad("The address must not contain “?” or “#”.")); }
    let host = u.host_str().ok_or_else(|| bad("The address has no host name."))?.to_lowercase();
    let port = u.port_or_known_default().unwrap_or(443);
    allowed_name(cfg, &host, port)?;
    let name = u.path_segments().and_then(|mut s| s.rfind(|p| !p.is_empty()).map(str::to_string)).unwrap_or_default();
    let name: String = name.trim_end_matches(".git").chars().filter(|c| c.is_alphanumeric() || "-_.".contains(*c)).take(60).collect();
    let name = name.trim_matches('.').to_string();
    if name.is_empty() { return Err(bad("The address does not name a repository.")); }
    Ok(Remote { url: u.to_string(), host, name })
}

fn trusted(cfg: &Config, host: &str, port: u16) -> bool {
    cfg.trusted_git_hosts.iter().any(|t| *t == format!("{host}:{port}") || (t == host && port == 443))
}

fn allowed_name(cfg: &Config, host: &str, port: u16) -> Result<bool> {
    if trusted(cfg, host, port) { return Ok(true); }
    let hint = "To use a server on your own network, add it to GTM_TRUSTED_GIT_HOSTS and restart.";
    if port != 443 { return Err(AppError::denied("Only port 443 is allowed for Git servers.").hint(hint)); }
    let literal = host.trim_matches(['[', ']']).parse::<IpAddr>().ok();
    if literal.is_some_and(|ip| !is_public(ip)) || host == "localhost" || host.ends_with(".localhost") || host.ends_with(".local") || host.ends_with(".internal") || (literal.is_none() && !host.contains('.')) {
        return Err(AppError::denied("That address points to a private or local network.").hint(hint));
    }
    Ok(false)
}

async fn connect(cfg: &Config, host: &str, port: u16) -> Result<TcpStream> {
    let trusted = allowed_name(cfg, host, port)?;
    let resolved: std::io::Result<Vec<SocketAddr>> = tokio::net::lookup_host((host.trim_matches(['[', ']']), port)).await.map(Iterator::collect);
    if let Ok(a) = &resolved {
        if !trusted && (a.is_empty() || a.iter().any(|a| !is_public(a.ip()))) {
            return Err(AppError::denied("The Git server's name resolves to a private or local address.").hint("Add it to GTM_TRUSTED_GIT_HOSTS if you trust it."));
        }
    }
    let gone = || AppError::new(axum::http::StatusCode::BAD_GATEWAY, "network", "The Git server could not be reached.").hint("Check the address and your internet connection.");
    if let Some(up) = &cfg.upstream_proxy {
        // An operator-configured outbound proxy does its own name resolution.
        let u = url::Url::parse(up).map_err(|_| AppError::bad("GTM_UPSTREAM_PROXY is not a valid address."))?;
        let mut s = TcpStream::connect((u.host_str().unwrap_or(""), u.port_or_known_default().unwrap_or(3128))).await.map_err(|_| gone())?;
        s.write_all(format!("CONNECT {host}:{port} HTTP/1.1\r\nHost: {host}:{port}\r\n\r\n").as_bytes()).await?;
        let head = read_head(&mut s).await.ok_or_else(gone)?;
        if head.split(' ').nth(1) != Some("200") { return Err(gone()); }
        return Ok(s);
    }
    let addrs = resolved.map_err(|_| gone())?;
    tokio::time::timeout(std::time::Duration::from_secs(20), TcpStream::connect(&addrs[..])).await.map_err(|_| gone())?.map_err(|_| gone())
}

async fn read_head(s: &mut TcpStream) -> Option<String> {
    let mut b = vec![];
    while !b.ends_with(b"\r\n\r\n") {
        if b.len() > 8192 { return None; }
        let mut c = [0];
        if s.read(&mut c).await.ok()? == 0 { return None; }
        b.push(c[0]);
    }
    String::from_utf8(b).ok()
}

pub struct Guard { pub url: String, task: JoinHandle<()>, pub refused: std::sync::Arc<std::sync::Mutex<Option<AppError>>> }
impl Drop for Guard { fn drop(&mut self) { self.task.abort(); } }

pub async fn start(cfg: &Config) -> Result<Guard> {
    let l = TcpListener::bind("127.0.0.1:0").await?;
    let url = format!("http://{}", l.local_addr()?);
    let refused = std::sync::Arc::new(std::sync::Mutex::new(None));
    let (cfg, r) = (cfg.clone(), refused.clone());
    let task = tokio::spawn(async move {
        while let Ok((mut s, _)) = l.accept().await {
            let (cfg, r) = (cfg.clone(), r.clone());
            tokio::spawn(async move {
                let Some(head) = read_head(&mut s).await else { return };
                let mut w = head.split(' ');
                let target = if w.next() == Some("CONNECT") { w.next().and_then(|t| t.rsplit_once(':')).and_then(|(h, p)| Some((h.to_lowercase(), p.parse::<u16>().ok()?))) } else { None };
                let Some((host, port)) = target else { let _ = s.write_all(b"HTTP/1.1 405 Method Not Allowed\r\n\r\n").await; return };
                match connect(&cfg, &host, port).await {
                    Ok(mut up) => {
                        if s.write_all(b"HTTP/1.1 200 Connection established\r\n\r\n").await.is_ok() { let _ = tokio::io::copy_bidirectional(&mut s, &mut up).await; }
                    }
                    Err(e) => { *r.lock().unwrap() = Some(e); let _ = s.write_all(b"HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n").await; }
                }
            });
        }
    });
    Ok(Guard { url, task, refused })
}
