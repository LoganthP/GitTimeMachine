//! Dependencies that are written in the code at one commit.
//!
//! An edge is `stated` when an import statement names a file that exists in the same tree. It is not
//! stated when a common alias had to be guessed. Nothing is executed and no build configuration is run.
use crate::{error::Result, index::Index};
use git2::{Commit, Oid, Repository};
use regex::Regex;
use serde::Serialize;
use std::{collections::{HashMap, HashSet}, sync::{Arc, LazyLock}};

const MAX_FILES: usize = 6000;
const MAX_SIZE: usize = 400_000;

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Edge { pub from: String, pub to: String, pub line: u32, pub spec: String, pub stated: bool }
#[derive(Serialize, Default)]
pub struct Graph { pub edges: Vec<Edge>, pub scanned: usize, pub skipped: usize, pub external: Vec<(String, u32)> }
/// (kind, text, line) found in one blob, before it is matched to a path.
pub type Raw = Arc<Vec<(char, String, u32)>>;

macro_rules! re { ($n:ident, $e:expr) => { static $n: LazyLock<Regex> = LazyLock::new(|| Regex::new($e).unwrap()); }; }
re!(JS, r#"(?:\b(?:import|export)\b[^'"`;()]*?\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|(?m:^)\s*import\s*)['"]([^'"\n]+)['"]"#);
re!(PY_FROM, r"(?m)^[ \t]*from[ \t]+([.\w]+)[ \t]+import[ \t]+\(?([^\n#]*)");
re!(PY_IMP, r"(?m)^[ \t]*import[ \t]+([\w., \t]+)");
re!(RS_MOD, r"(?m)^[ \t]*(?:pub(?:\([^)]*\))?[ \t]+)?mod[ \t]+(\w+)[ \t]*;");
re!(RS_USE, r"(?m)^[ \t]*(?:pub(?:\([^)]*\))?[ \t]+)?use[ \t]+(?:::)?((?:\w+)(?:::\w+)*)(?:::[{*]|[ \t]*;|[ \t]+as\b)");
re!(C_INC, r#"(?m)^[ \t]*#[ \t]*include[ \t]+"([^"\n]+)""#);
re!(GO_IMP, r#"(?m)^[ \t]*(?:import[ \t]+)?(?:[\w.]+[ \t]+)?"([\w./\-]+)"[ \t]*$"#);
re!(JAVA, r"(?m)^[ \t]*import[ \t]+(?:static[ \t]+)?([\w.]+)");
re!(CSS, r#"@import[ \t]+(?:url\()?['"]([^'"\n]+)['"]"#);
re!(HTML, r#"<(?:script|link|img|iframe)\b[^>]*?\b(?:src|href)=["']([^"':?#]+)["']"#);
re!(PKG, r#"(?m)^name[ \t]*=[ \t]*"([\w\-]+)""#);
re!(GOMOD, r"(?m)^module[ \t]+(\S+)");

fn lang(path: &str) -> char {
    match path.rsplit('.').next().unwrap_or("") {
        "js" | "jsx" | "ts" | "tsx" | "mjs" | "cjs" | "mts" | "vue" | "svelte" => 'j', "py" => 'p', "rs" => 'r',
        "c" | "h" | "cc" | "cpp" | "hpp" | "cxx" | "hh" => 'c', "go" => 'g', "java" | "kt" => 'v', "css" | "scss" => 's', "html" | "htm" => 'h', _ => ' ',
    }
}

/// Blanks out whole-line comments, keeping line numbers.
fn uncomment(t: &str, l: char) -> String {
    let mut block = false;
    t.split('\n').map(|x| {
        let s = x.trim_start();
        if block { if s.contains("*/") { block = false; } return ""; }
        if l != 'p' && l != 'h' && s.starts_with("/*") { block = !s.contains("*/"); return ""; }
        if (l == 'p' && s.starts_with('#')) || (l != 'p' && l != 'h' && (s.starts_with("//") || s.starts_with("* "))) { "" } else { x }
    }).collect::<Vec<_>>().join("\n")
}

fn extract(text: &str, l: char) -> Vec<(char, String, u32)> {
    let t = uncomment(text, l);
    let line = |i: usize| t[..i].bytes().filter(|b| *b == b'\n').count() as u32 + 1;
    let mut out = vec![];
    let mut add = |r: &Regex, k: char| for c in r.captures_iter(&t) { let m = c.get(1).unwrap(); out.push((k, m.as_str().trim().to_string(), line(m.start()))); };
    match l {
        'j' => add(&JS, 'j'), 'r' => { add(&RS_MOD, 'm'); add(&RS_USE, 'u'); } 'c' => add(&C_INC, 'c'), 'g' => add(&GO_IMP, 'g'), 'v' => add(&JAVA, 'v'), 's' => add(&CSS, 's'), 'h' => add(&HTML, 'h'),
        'p' => {
            for c in PY_FROM.captures_iter(&t) {
                let (m, names) = (c.get(1).unwrap(), &c[2]);
                let n = line(m.start());
                out.push(('p', m.as_str().into(), n));
                // `from package import module` may name files, too.
                for x in names.split(',').filter_map(|x| x.split_whitespace().next()).map(|x| x.trim_matches(['(', ')'])).filter(|x| !x.is_empty() && *x != "*") {
                    out.push(('q', format!("{}{}{x}", m.as_str(), if m.as_str().ends_with('.') { "" } else { "." }), n));
                }
            }
            for c in PY_IMP.captures_iter(&t) { let m = c.get(1).unwrap(); for x in m.as_str().split(',') { if let Some(x) = x.split_whitespace().next() { out.push(('p', x.into(), line(m.start()))); } } }
        }
        _ => {}
    }
    out
}

fn join(dir: &str, rel: &str) -> Option<String> {
    let mut v: Vec<&str> = if rel.starts_with('/') { vec![] } else { dir.split('/').filter(|s| !s.is_empty()).collect() };
    for p in rel.split('/') { match p { "" | "." => {} ".." => { v.pop()?; } p => v.push(p) } }
    Some(v.join("/"))
}
fn parent(p: &str) -> &str { p.rsplit_once('/').map(|x| x.0).unwrap_or("") }

struct World<'a> { paths: &'a HashSet<String>, crates: HashMap<String, String>, gomods: Vec<(String, String)>, by_name: HashMap<&'a str, Vec<&'a str>> }
impl World<'_> {
    fn first(&self, c: impl IntoIterator<Item = String>) -> Option<String> { c.into_iter().find(|p| self.paths.contains(p)) }
    fn js(&self, base: &str) -> Option<String> {
        let stem = base.strip_suffix(".js").or(base.strip_suffix(".jsx")).unwrap_or(base);
        self.first(["", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".vue", ".svelte", ".css", ".json", "/index.ts", "/index.tsx", "/index.js", "/index.jsx"].iter().map(|s| format!("{base}{s}")).chain([format!("{stem}.ts"), format!("{stem}.tsx")]))
    }
    fn rust_mod(&self, dir: &str, parts: &[&str]) -> Option<String> {
        // The longest prefix that is a file wins; the rest names items inside it.
        (1..=parts.len()).rev().find_map(|n| { let p = join(dir, &parts[..n].join("/"))?; self.first([format!("{p}.rs"), format!("{p}/mod.rs")]) })
    }
    /// Returns the target and whether it was stated outright.
    fn resolve(&self, from: &str, kind: char, spec: &str) -> Option<(String, bool)> {
        let dir = parent(from);
        let yes = |p: Option<String>| p.map(|p| (p, true));
        match kind {
            'j' if spec.starts_with('.') => yes(self.js(&join(dir, spec)?)),
            'j' => { let r = spec.strip_prefix("@/").or(spec.strip_prefix("~/"))?; let root = from.find("src/").map(|i| &from[..i]).unwrap_or(""); self.js(&format!("{root}src/{r}")).or_else(|| self.js(r)).map(|p| (p, false)) }
            's' => { let p = join(dir, spec)?; yes(self.first([p.clone(), format!("{p}.css"), format!("{p}.scss")])) }
            'h' => { let p = join(dir, spec)?; yes(self.first([p])).or_else(|| join("", spec).filter(|p| spec.starts_with('/') && self.paths.contains(p)).map(|p| (p, true))) }
            'c' => { let p = join(dir, spec)?; if let Some(p) = self.first([p]) { return Some((p, true)); } let c = self.by_name.get(spec.rsplit('/').next()?)?; let h: Vec<_> = c.iter().filter(|p| p.ends_with(spec)).collect(); (h.len() == 1).then(|| (h[0].to_string(), false)) }
            'p' | 'q' => {
                let dots = spec.chars().take_while(|c| *c == '.').count();
                let rest = spec[dots..].replace('.', "/");
                let py = |b: String| self.first([format!("{b}.py"), format!("{b}/__init__.py")]);
                if dots > 0 { let mut d = dir.to_string(); for _ in 1..dots { d = parent(&d).to_string(); } return yes(py(join(&d, &rest)?)); }
                // Absolute imports start at the top, at src/, or at a folder above the importing file.
                let mut roots = vec![String::new(), "src/".into()];
                let mut d = dir; while !d.is_empty() { roots.push(format!("{d}/")); d = parent(d); }
                yes(roots.into_iter().find_map(|r| py(format!("{r}{rest}"))))
            }
            'm' => { let name = from.rsplit('/').next()?; let d = if matches!(name, "mod.rs" | "lib.rs" | "main.rs") { dir.to_string() } else { from.strip_suffix(".rs")?.to_string() }; yes(self.first([join(&d, &format!("{spec}.rs"))?, join(&d, &format!("{spec}/mod.rs"))?])) }
            'u' => {
                let p: Vec<&str> = spec.split("::").collect();
                let root = |d: &str| self.first([format!("{d}lib.rs"), format!("{d}main.rs")]);
                let src = from.rfind("src/").map(|i| &from[..i + 4]).unwrap_or("");
                let own = if matches!(from.rsplit('/').next()?, "mod.rs" | "lib.rs" | "main.rs") { dir.to_string() } else { from.strip_suffix(".rs")?.to_string() };
                let r = match p[0] {
                    "crate" => self.rust_mod(src, &p[1..]).or_else(|| root(src)),
                    "self" => self.rust_mod(&own, &p[1..]),
                    "super" => self.rust_mod(parent(&own), &p[1..]),
                    k => { let Some(d) = self.crates.get(k) else { return self.rust_mod(&own, &p).map(|p| (p, true)) }; self.rust_mod(&format!("{d}src/"), &p[1..]).or_else(|| root(&format!("{d}src/"))) }
                };
                yes(r)
            }
            'g' => self.gomods.iter().find_map(|(m, d)| { let r = spec.strip_prefix(m.as_str())?; Some(join(d, r.trim_start_matches('/'))? + "/") }).filter(|d| self.paths.iter().any(|p| p.starts_with(d.as_str()) && p.ends_with(".go"))).map(|d| (d, true)),
            'v' => { let tail = spec.replace('.', "/"); let n = tail.rsplit('/').next()?; ["java", "kt"].iter().find_map(|e| { let f = format!("{n}.{e}"); let h: Vec<_> = self.by_name.get(f.as_str())?.iter().filter(|p| p.ends_with(&format!("{tail}.{e}"))).collect(); (h.len() == 1).then(|| (h[0].to_string(), true)) }) }
            _ => None,
        }
    }
}

pub fn scan(repo: &Repository, ix: &Index, c: &Commit) -> Result<Arc<Graph>> {
    let tree = c.tree_id();
    if let Some(g) = ix.deps.lock().unwrap().get(&tree) { return Ok(g.clone()); }
    let mut files: Vec<(String, Oid)> = vec![];
    c.tree()?.walk(git2::TreeWalkMode::PreOrder, |d, e| {
        if e.kind() == Some(git2::ObjectType::Blob) { files.push((format!("{d}{}", String::from_utf8_lossy(e.name_bytes())), e.id())); }
        git2::TreeWalkResult::Ok
    })?;
    let paths: HashSet<String> = files.iter().map(|f| f.0.clone()).collect();
    let text = |o: Oid| repo.find_blob(o).ok().filter(|b| b.size() <= MAX_SIZE && !b.is_binary()).map(|b| String::from_utf8_lossy(b.content()).into_owned());
    let mut w = World { paths: &paths, crates: HashMap::new(), gomods: vec![], by_name: HashMap::new() };
    for (p, o) in &files {
        w.by_name.entry(p.rsplit('/').next().unwrap_or(p)).or_default().push(p);
        let d = if p.contains('/') { format!("{}/", parent(p)) } else { String::new() };
        if p.ends_with("Cargo.toml") { if let Some(m) = text(*o).and_then(|t| PKG.captures(&t).map(|c| c[1].replace('-', "_"))) { w.crates.insert(m, d); } }
        else if p.ends_with("go.mod") { if let Some(m) = text(*o).and_then(|t| GOMOD.captures(&t).map(|c| c[1].to_string())) { w.gomods.push((m, d)); } }
    }
    let (mut g, mut ext, mut seen) = (Graph::default(), HashMap::<String, u32>::new(), HashSet::new());
    for (p, o) in files.iter().filter(|f| lang(&f.0) != ' ') {
        if g.scanned >= MAX_FILES || p.contains("node_modules/") || p.contains("/vendor/") { g.skipped += 1; continue; }
        let hit = ix.raw_deps.lock().unwrap().get(o).cloned();
        let raw = match hit { Some(r) => r, None => {
            let Some(t) = text(*o) else { g.skipped += 1; continue };
            let r: Raw = Arc::new(extract(&t, lang(p)));
            let mut m = ix.raw_deps.lock().unwrap();
            if m.len() > 60_000 { m.clear(); }
            m.insert(*o, r.clone());
            r
        } };
        g.scanned += 1;
        for (k, spec, line) in raw.iter() {
            match w.resolve(p, *k, spec) {
                Some((to, stated)) if to != *p => { if seen.insert((p.clone(), to.clone())) { g.edges.push(Edge { from: p.clone(), to, line: *line, spec: spec.clone(), stated }); } }
                Some(_) => {}
                None if matches!(k, 'j') && !spec.starts_with('.') => { let n: Vec<_> = spec.split('/').take(if spec.starts_with('@') { 2 } else { 1 }).collect(); *ext.entry(n.join("/")).or_default() += 1; }
                None if *k == 'p' && !spec.starts_with('.') => { *ext.entry(spec.split('.').next().unwrap_or("").into()).or_default() += 1; }
                None if *k == 'u' && spec.starts_with(|c: char| c.is_ascii_lowercase()) && !matches!(spec.split("::").next(), Some("crate" | "self" | "super" | "std" | "core" | "alloc")) => { *ext.entry(spec.split("::").next().unwrap_or("").into()).or_default() += 1; }
                None => {}
            }
        }
    }
    g.edges.sort_by(|a, b| (&a.from, a.line, &a.to).cmp(&(&b.from, b.line, &b.to)));
    g.external = ext.into_iter().collect();
    g.external.sort_by_key(|e| (std::cmp::Reverse(e.1), e.0.clone()));
    let g = Arc::new(g);
    let mut m = ix.deps.lock().unwrap();
    if m.len() >= 24 { m.clear(); }
    m.insert(tree, g.clone());
    Ok(g)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reads_imports_and_ignores_comments() {
        let js = "import a from './a';\n// import b from './b'\nimport {\n  c,\n} from \"../c\";\nconst d = require('d');\nexport * from './e';\nimport './side.css';\n";
        let v: Vec<_> = extract(js, 'j').into_iter().map(|x| (x.1, x.2)).collect();
        assert_eq!(v, [("./a".into(), 1), ("../c".into(), 5), ("d".to_string(), 6), ("./e".into(), 7), ("./side.css".into(), 8)]);
        let rs: Vec<_> = extract("pub mod x;\nuse crate::x::Y;\nmod inline { }\n", 'r').into_iter().map(|x| x.1).collect();
        assert_eq!(rs, ["x", "crate::x::Y"]);
    }
}
