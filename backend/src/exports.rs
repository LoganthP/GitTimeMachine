//! Reports. All figures come from the index or directly from Git.
use crate::{api::{commit_rows, CommitFilter}, error::{AppError, Result}, gitops::{self, Side}, index::Index, recovery, App};
use chrono::{DateTime, FixedOffset, TimeZone, Utc};
use git2::Repository;
use serde_json::{json, Value};
use std::{collections::{BTreeMap, HashMap}, fmt::Write as _};

pub fn iso(t: i64, off: i32) -> String {
    FixedOffset::east_opt(off * 60).unwrap_or(FixedOffset::east_opt(0).unwrap()).timestamp_opt(t, 0).single().map(|d| d.to_rfc3339()).unwrap_or_default()
}
/// Quotes a CSV cell and defuses values a spreadsheet would run as a formula.
fn cell(v: &str) -> String {
    let v = if v.starts_with(['=', '+', '-', '@', '\t', '\r']) { format!("'{v}") } else { v.to_string() };
    if v.contains([',', '"', '\n', '\r']) { format!("\"{}\"", v.replace('"', "\"\"")) } else { v }
}
fn csv(head: &[&str], rows: impl Iterator<Item = Vec<String>>) -> String {
    let mut s = String::from("\u{feff}");
    let _ = writeln!(s, "{}\r", head.join(","));
    for r in rows { let _ = writeln!(s, "{}\r", r.iter().map(|c| cell(c)).collect::<Vec<_>>().join(",")); }
    s
}
fn md(v: &str) -> String { v.replace('|', "\\|").replace(['\n', '\r'], " ").replace('<', "&lt;") }
fn s(v: &Value) -> String { match v { Value::String(s) => s.clone(), Value::Null => String::new(), v => v.to_string() } }

pub fn day(at: i64, tz: i32) -> String { DateTime::<Utc>::from_timestamp(at + tz as i64 * 60, 0).map(|d| d.format("%Y-%m-%d").to_string()).unwrap_or_default() }

pub fn export(app: &App, id: &str, file: &str, f: &CommitFilter, from: Option<&str>, to: Option<&str>) -> Result<(String, &'static str)> {
    let row = app.repo_row(id)?;
    let title = |t: &str| format!("# {t}: {}\n\nCreated by GitTimeMachine on {} from the repository's own Git data.\n\n", md(&row.name), Utc::now().format("%Y-%m-%d %H:%M UTC"));
    const C: &str = "text/csv; charset=utf-8";
    const J: &str = "application/json";
    const M: &str = "text/markdown; charset=utf-8";
    Ok(match file {
        "commits.csv" | "commits.json" | "commits.md" => {
            let ix = app.index(id)?;
            let seqs = f.run(app, id, &ix)?;
            let rows = commit_rows(app, id, &ix, &seqs, true)?;
            match file {
                "commits.json" => (serde_json::to_string_pretty(&json!({"repository": row.name, "count": rows.len(), "commits": rows}))?, J),
                "commits.csv" => (csv(&["hash", "parents", "author", "author_email", "author_date", "committer", "commit_date", "merge", "files", "added", "removed", "subject"], rows.iter().map(|r| vec![
                    s(&r["oid"]), r["parents"].as_array().map(|p| p.iter().map(s).collect::<Vec<_>>().join(" ")).unwrap_or_default(), s(&r["author"]), s(&r["email"]), s(&r["date"]),
                    s(&r["committer"]), s(&r["commit_date"]), s(&r["merge"]), s(&r["files"]), s(&r["adds"]), s(&r["dels"]), s(&r["summary"])])), C),
                _ => {
                    let mut o = title("Commit summary");
                    let _ = writeln!(o, "{} commits\n", rows.len());
                    let mut last = String::new();
                    for r in &rows {
                        let d = s(&r["date"]).chars().take(10).collect::<String>();
                        if d != last { let _ = writeln!(o, "\n## {d}\n"); last = d; }
                        let _ = writeln!(o, "- `{}` {} ({}, {} files, +{} −{})", &s(&r["oid"])[..8], md(&s(&r["summary"])), md(&s(&r["author"])), r["files"], r["adds"], r["dels"]);
                    }
                    (o, M)
                }
            }
        }
        "branches.csv" | "branches.md" => {
            let v = overview(app, id)?;
            let b = v["branches"].as_array().cloned().unwrap_or_default();
            let cols = ["name", "kind", "head", "oid", "last_commit", "commits", "ahead", "behind"];
            let rows = b.iter().map(|b| vec![s(&b["name"]), s(&b["kind"]), s(&b["head"]), s(&b["oid"]), iso(b["time"].as_i64().unwrap_or(0), 0), s(&b["commits"]), s(&b["ahead"]), s(&b["behind"])]);
            if file.ends_with("csv") { (csv(&cols, rows), C) } else {
                let mut o = title("Branch summary");
                let _ = writeln!(o, "Ahead and behind are counted against HEAD.\n\n| {} |\n|{}", cols.join(" | "), "---|".repeat(cols.len()));
                for r in rows { let _ = writeln!(o, "| {} |", r.iter().map(|c| md(c)).collect::<Vec<_>>().join(" | ")); }
                (o, M)
            }
        }
        "activity.json" => (serde_json::to_string_pretty(&overview(app, id)?)?, J),
        "activity.md" => {
            let v = overview(app, id)?;
            let mut o = title("Repository activity");
            for (l, k) in [("Commits", "commits"), ("Merge commits", "merges"), ("Contributors", "contributor_count"), ("Files at HEAD", "files"), ("Files deleted and gone from HEAD", "deleted")] { let _ = writeln!(o, "- {l}: {}", s(&v[k])); }
            let _ = writeln!(o, "- First commit: {}\n- Latest commit: {}", iso(v["first"].as_i64().unwrap_or(0), 0), iso(v["latest"]["time"].as_i64().unwrap_or(0), 0));
            let _ = writeln!(o, "\n## Contributors\n\n| Name | Commits | Added | Removed |\n|---|---|---|---|");
            for c in v["contributors"].as_array().into_iter().flatten() { let _ = writeln!(o, "| {} | {} | {} | {} |", md(&s(&c["name"])), c["commits"], c["adds"], c["dels"]); }
            let _ = writeln!(o, "\n## Commits per month\n\n| Month | Commits | Added | Removed |\n|---|---|---|---|");
            for m in v["months"].as_array().into_iter().flatten() { let _ = writeln!(o, "| {} | {} | {} | {} |", s(&m[0]), m[1], m[2], m[3]); }
            let _ = writeln!(o, "\n## Most changed files\n\n| File | Changes |\n|---|---|");
            for h in v["hot"].as_array().into_iter().flatten() { let _ = writeln!(o, "| {} | {} |", md(&s(&h[0])), h[1]); }
            (o, M)
        }
        "recovery.json" => (serde_json::to_string_pretty(&json!({"repository": row.name, "entries": recovery::log(app, Some(id))?}))?, J),
        "recovery.csv" | "recovery.md" => {
            let l = recovery::log(app, Some(id))?;
            let k = ["at", "commit", "path", "destination", "action", "outcome", "detail", "sha256", "blob", "backup"];
            let rows = l.iter().map(|e| k.iter().map(|k| if *k == "at" { iso(e["at"].as_i64().unwrap_or(0), 0) } else { s(&e[*k]) }).collect::<Vec<_>>());
            if file.ends_with("csv") { (csv(&k, rows), C) } else {
                let mut o = title("Recovery report");
                let _ = writeln!(o, "| {} |\n|{}", k.join(" | "), "---|".repeat(k.len()));
                for r in rows { let _ = writeln!(o, "| {} |", r.iter().map(|c| md(c)).collect::<Vec<_>>().join(" | ")); }
                (o, M)
            }
        }
        "diff.patch" | "diff.md" => {
            let repo = app.open_repo(id)?;
            let (Some(a), Some(b)) = (from, to) else { return Err(AppError::bad("Choose two versions to compare.")) };
            let (sa, sb) = (Side::parse(&repo, a)?, Side::parse(&repo, b)?);
            if file == "diff.patch" { (String::from_utf8_lossy(&gitops::patch_text(&repo, &sa, &sb)?).into_owned(), "text/x-patch; charset=utf-8") } else {
                let ch = gitops::compare(&repo, &sa, &sb)?;
                let mut o = title("Comparison");
                let _ = writeln!(o, "From `{}` to `{}`: {} files, +{} −{}\n\n| Status | File | Added | Removed |\n|---|---|---|---|", md(a), md(b), ch.len(), ch.iter().map(|c| c.adds).sum::<u32>(), ch.iter().map(|c| c.dels).sum::<u32>());
                for c in ch {
                    let name = c.old_path.as_ref().map(|p| format!("{p} → {}", c.path)).unwrap_or(c.path);
                    let _ = writeln!(o, "| {} | {} | {} | {} |", c.status, md(&name), if c.binary { "binary".into() } else { c.adds.to_string() }, if c.binary { "binary".into() } else { c.dels.to_string() });
                }
                (o, M)
            }
        }
        "report.html" => (html_report(app, id, &row.name)?, "text/html; charset=utf-8"),
        _ => return Err(AppError::missing("There is no report with that name.")),
    })
}

pub fn overview(app: &App, id: &str) -> Result<Value> {
    let ix = app.index(id)?;
    let repo = app.open_repo(id)?;
    if ix.is_empty() { return Ok(json!({"empty": true, "commits": 0})); }
    let head = repo.head().ok().and_then(|h| h.peel_to_commit().ok()).map(|c| c.id()).unwrap_or(ix.commits[ix.len() - 1].oid);
    if let Some((h, v)) = &*ix.overview.lock().unwrap() { if *h == head { return Ok(v.clone()); } }
    let v = compute(app, id, &repo, &ix, head)?;
    *ix.overview.lock().unwrap() = Some((head, v.clone()));
    Ok(v)
}

fn compute(app: &App, id: &str, repo: &Repository, ix: &Index, head: git2::Oid) -> Result<Value> {
    let hs = ix.seq(head)?;
    let present = gitops::tree_paths(&repo.find_commit(head)?.tree()?)?;
    let (mut days, mut months) = (BTreeMap::<String, u32>::new(), BTreeMap::<String, (u32, u64, u64)>::new());
    let mut people = vec![(0u32, 0u64, 0u64, 0i64); ix.authors.len()];
    let (mut ext, mut hot) = (HashMap::<String, u32>::new(), HashMap::<u32, u32>::new());
    let mut kinds = BTreeMap::<char, u32>::new();
    let mut del_months = BTreeMap::<String, u32>::new();
    for (i, c) in ix.commits.iter().enumerate() {
        let d = day(c.at, c.atz);
        *days.entry(d.clone()).or_default() += 1;
        let month = d.get(..7).unwrap_or("").to_string();
        let m = months.entry(month.clone()).or_default();
        m.0 += 1; m.1 += c.adds as u64; m.2 += c.dels as u64;
        let p = &mut people[c.author as usize];
        p.0 += 1; p.1 += c.adds as u64; p.2 += c.dels as u64; p.3 = p.3.max(c.at);
        for e in ix.events(i as u32) {
            let path = &ix.paths[e.path as usize];
            let name = path.rsplit('/').next().unwrap_or("");
            *ext.entry(name.rfind('.').filter(|&i| i > 0).map(|i| name[i..].to_lowercase()).unwrap_or_else(|| "no extension".into())).or_default() += 1;
            *hot.entry(e.path).or_default() += 1;
            *kinds.entry(e.status).or_default() += 1;
            if e.status == 'D' { *del_months.entry(month.clone()).or_default() += 1; }
        }
    }
    let mut contributors: Vec<_> = people.iter().enumerate().map(|(i, p)| json!({"name": ix.authors[i].0, "email": ix.authors[i].1, "commits": p.0, "adds": p.1, "dels": p.2, "last": p.3})).collect();
    contributors.sort_by_key(|c| std::cmp::Reverse(c["commits"].as_u64()));
    let mut ext: Vec<_> = ext.into_iter().collect(); ext.sort_by_key(|e| (std::cmp::Reverse(e.1), e.0.clone()));
    let mut hot: Vec<_> = hot.into_iter().map(|(p, n)| (ix.paths[p as usize].clone(), n)).collect(); hot.sort_by_key(|e| (std::cmp::Reverse(e.1), e.0.clone()));

    // Growth is measured, not estimated: the real tree is counted at up to 40 commits along HEAD's first-parent line.
    let mut line = ix.first_parents(hs); line.reverse();
    let step = (line.len() as f64 / 40.0).max(1.0);
    let mut picks: Vec<u32> = (0..).map(|i| (i as f64 * step) as usize).take_while(|&i| i < line.len()).map(|i| line[i]).collect();
    if picks.last() != Some(&hs) { picks.push(hs); }
    let odb = repo.odb()?;
    let mut growth = vec![];
    for s in picks {
        let (mut n, mut bytes) = (0u32, 0u64);
        let mut sizes = ix.sizes.lock().unwrap();
        // A version whose folder listing is lost has no size to report.
        let Ok(tree) = repo.find_commit(ix.commits[s as usize].oid).and_then(|c| c.tree()) else { continue };
        let whole = tree.walk(git2::TreeWalkMode::PreOrder, |_, e| {
            if e.kind() == Some(git2::ObjectType::Blob) { n += 1; bytes += *sizes.entry(e.id()).or_insert_with(|| odb.read_header(e.id()).map(|h| h.0 as u64).unwrap_or(0)); }
            git2::TreeWalkResult::Ok
        });
        if whole.is_ok() { growth.push(json!([ix.commits[s as usize].at, n, bytes])); }
    }

    let refs = gitops::refs(repo)?;
    let newest = ix.commits.iter().map(|c| c.at).max().unwrap_or(0);
    let hr = ix.ancestors(hs);
    let mut branches = vec![];
    for r in refs["refs"].as_array().into_iter().flatten().filter(|r| r["kind"] != "tag").take(300) {
        let Some(&seq) = r["oid"].as_str().and_then(|o| git2::Oid::from_str(o).ok()).and_then(|o| ix.by_oid.get(&o)) else { continue };
        let br = ix.ancestors(seq);
        let count = |f: &dyn Fn(usize) -> bool| (0..ix.len()).filter(|&i| f(i)).count();
        let recent = (0..=seq as usize).filter(|&i| br[i] && ix.commits[i].at >= newest - 90 * 86400).count();
        branches.push(json!({"name": r["name"], "kind": r["kind"], "head": r["head"], "oid": r["oid"], "time": r["time"], "commits": count(&|i| br[i]),
            "ahead": count(&|i| br[i] && !hr[i]), "behind": count(&|i| hr[i] && !br[i]), "recent": recent, "active": ix.commits[seq as usize].at >= newest - 90 * 86400}));
    }
    let deleted = ix.deleted(&present, None);
    let latest = *(0..ix.len() as u32).collect::<Vec<_>>().iter().max_by_key(|&&i| (ix.commits[i as usize].ct, i)).unwrap();
    let recent: Vec<u32> = (0..ix.len() as u32).rev().take(12).collect();
    let recent = commit_rows(app, id, ix, &recent, false)?;
    let mut events: Vec<Value> = recent.iter().map(|c| json!({"kind": if c["merge"] == true { "merge" } else { "commit" }, "time": c["time"], "text": c["summary"], "who": c["author"], "oid": c["oid"]})).collect();
    for t in refs["refs"].as_array().into_iter().flatten().filter(|r| r["kind"] == "tag").take(6) { events.push(json!({"kind": "tag", "time": t["time"], "text": t["name"], "oid": t["oid"]})); }
    for (s, e) in deleted.iter().take(6) { let c = &ix.commits[*s as usize]; events.push(json!({"kind": "deletion", "time": c.at, "text": ix.paths[e.path as usize], "who": ix.authors[c.author as usize].0, "oid": c.oid.to_string()})); }
    events.sort_by_key(|e| std::cmp::Reverse(e["time"].as_i64()));
    events.truncate(14);
    Ok(json!({
        "empty": false, "commits": ix.len(), "merges": ix.commits.iter().filter(|c| c.parent_count > 1).count(),
        "contributor_count": ix.authors.len(), "files": present.len(), "deleted": deleted.len(), "deletions": kinds.get(&'D').copied().unwrap_or(0),
        "first": ix.commits.iter().map(|c| c.at).min(), "latest": commit_rows(app, id, ix, &[latest], false)?.pop(),
        "adds": ix.commits.iter().map(|c| c.adds as u64).sum::<u64>(), "dels": ix.commits.iter().map(|c| c.dels as u64).sum::<u64>(),
        "active_days": days.len(), "days": days.into_iter().collect::<Vec<_>>(), "months": months.into_iter().map(|(k, v)| json!([k, v.0, v.1, v.2])).collect::<Vec<_>>(),
        "deleted_months": del_months.into_iter().collect::<Vec<_>>(), "kinds": kinds.into_iter().map(|(k, v)| (k.to_string(), v)).collect::<BTreeMap<_, _>>(),
        "contributors": contributors.into_iter().take(100).collect::<Vec<_>>(), "ext": ext.into_iter().take(12).collect::<Vec<_>>(), "hot": hot.into_iter().take(15).collect::<Vec<_>>(),
        "growth": growth, "branches": branches, "events": events, "tags": refs["refs"].as_array().map(|r| r.iter().filter(|r| r["kind"] == "tag").count()),
    }))
}

fn esc(s: &str) -> String { s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;") }
/// One self-contained page: figures, activity, people, branches, files and signals.
fn html_report(app: &App, id: &str, name: &str) -> Result<String> {
    let v = overview(app, id)?;
    let h = crate::insight::health(app, id)?;
    let list = |v: &Value| v.as_array().cloned().unwrap_or_default();
    let months = list(&v["months"]);
    let top = months.iter().filter_map(|m| m[1].as_u64()).max().unwrap_or(1).max(1);
    let w = 900.0 / months.len().max(1) as f64;
    let bars: String = months.iter().enumerate().map(|(i, m)| { let x = m[1].as_u64().unwrap_or(0) as f64 / top as f64 * 110.0; format!("<rect x='{:.1}' y='{:.1}' width='{:.1}' height='{x:.1}'><title>{}: {} commits</title></rect>", i as f64 * w, 120.0 - x, (w - 2.0).clamp(1.0, 60.0), s(&m[0]), m[1]) }).collect();
    let table = |head: &[&str], rows: Vec<Vec<String>>| format!("<table><tr>{}</tr>{}</table>", head.iter().map(|c| format!("<th>{c}</th>")).collect::<String>(), rows.iter().map(|r| format!("<tr>{}</tr>", r.iter().map(|c| format!("<td>{}</td>", esc(c))).collect::<String>())).collect::<String>());
    let people = table(&["Name", "Commits", "Added", "Removed"], list(&v["contributors"]).iter().take(40).map(|c| vec![s(&c["name"]), s(&c["commits"]), s(&c["adds"]), s(&c["dels"])]).collect());
    let branches = table(&["Branch", "Ahead of HEAD", "Behind HEAD", "Last commit"], list(&v["branches"]).iter().take(60).map(|b| vec![s(&b["name"]), s(&b["ahead"]), s(&b["behind"]), iso(b["time"].as_i64().unwrap_or(0), 0).chars().take(10).collect()]).collect());
    let hot = table(&["File", "Changes"], list(&v["hot"]).iter().map(|f| vec![s(&f[0]), s(&f[1])]).collect());
    let signals: String = list(&h["signals"]).iter().map(|x| format!("<h3>{}: {}</h3><p>{}</p><ul>{}</ul>", esc(&s(&x["title"])), esc(&s(&x["found"])), esc(&s(&x["rule"])), list(&x["evidence"]).iter().map(|e| format!("<li>{} <small>{}</small></li>", esc(&[&e["path"], &e["dir"], &e["label"]].iter().map(|v| s(v)).find(|s| !s.is_empty()).unwrap_or_default()), esc(&s(&e["value"])))).collect::<String>())).collect();
    let fig = |n: &str, l: &str| format!("<div><b>{}</b>{l}</div>", s(&v[n]));
    Ok(format!("<!doctype html><html lang='en'><meta charset='utf-8'><meta name='viewport' content='width=device-width'><title>{0} history report</title><style>body{{font:15px/1.5 system-ui,sans-serif;max-width:940px;margin:40px auto;padding:0 20px;color:#1b2127;background:#f7f8f9}}h1{{font-weight:300;font-size:40px;margin:0}}h2{{margin:44px 0 12px}}h3{{margin:20px 0 0}}table{{border-collapse:collapse;width:100%}}td,th{{text-align:left;padding:5px 12px 5px 0;border-bottom:1px solid #d9dee2;overflow-wrap:anywhere}}.n{{display:flex;flex-wrap:wrap;gap:28px;margin:28px 0}}.n b{{display:block;font-size:32px;font-weight:300}}svg{{width:100%;fill:#4a50c8}}small,p{{color:#55616c}}@media(prefers-color-scheme:dark){{body{{background:#101316;color:#e7ebef}}td,th{{border-color:#2b3239}}small,p{{color:#a0abb6}}svg{{fill:#8f98ff}}}}</style><h1>{0}</h1><p>Made by GitTimeMachine on {1} from the repository's own Git data.</p><div class='n'>{2}{3}{4}{5}{6}</div><h2>Commits by month</h2><svg viewBox='0 0 900 122' role='img' aria-label='Commits by month'>{bars}</svg><p>{7} to {8}</p><h2>People</h2>{people}<h2>Branches</h2>{branches}<h2>Most changed files</h2>{hot}<h2>Signals to look into</h2><p>These point to places worth a look. They do not measure quality or security.</p>{signals}</html>",
        esc(name), Utc::now().format("%Y-%m-%d %H:%M UTC"), fig("commits", "commits"), fig("merges", "merges"), fig("contributor_count", "people"), fig("files", "files at HEAD"), fig("deleted", "deleted files"), months.first().map(|m| s(&m[0])).unwrap_or_default(), months.last().map(|m| s(&m[0])).unwrap_or_default()))
}
