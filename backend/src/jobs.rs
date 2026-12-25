use crate::error::AppError;
use serde::Serialize;
use std::{collections::HashMap, sync::{atomic::{AtomicBool, AtomicU64, Ordering::Relaxed}, Arc, Mutex}};

#[derive(Default)]
pub struct Jobs(Mutex<HashMap<String, Arc<Job>>>);

pub struct Job {
    pub id: String,
    pub kind: &'static str,
    pub cancel: AtomicBool,
    pub done: AtomicU64,
    pub total: AtomicU64,
    inner: Mutex<Inner>,
}
struct Inner { phase: String, status: &'static str, error: Option<AppError>, repo: Option<String> }

#[derive(Serialize)]
pub struct JobView {
    id: String, kind: &'static str, phase: String, status: &'static str,
    done: u64, total: u64, repo: Option<String>, error: Option<String>, hint: Option<String>,
}

impl Job {
    pub fn phase(&self, p: &str, total: u64) {
        self.done.store(0, Relaxed);
        self.total.store(total, Relaxed);
        self.inner.lock().unwrap().phase = p.into();
    }
    pub fn cancelled(&self) -> bool { self.cancel.load(Relaxed) }
    pub fn set_repo(&self, id: &str) { self.inner.lock().unwrap().repo = Some(id.into()); }
    pub fn finish(&self, r: Result<(), AppError>) {
        let mut i = self.inner.lock().unwrap();
        match r {
            Ok(()) => i.status = "done",
            Err(e) if e.code == "cancelled" => i.status = "cancelled",
            Err(e) => { i.status = "failed"; i.error = Some(e); }
        }
    }
    pub fn view(&self) -> JobView {
        let i = self.inner.lock().unwrap();
        JobView {
            id: self.id.clone(), kind: self.kind, phase: i.phase.clone(), status: i.status,
            done: self.done.load(Relaxed), total: self.total.load(Relaxed), repo: i.repo.clone(),
            error: i.error.as_ref().map(|e| e.message.clone()), hint: i.error.as_ref().and_then(|e| e.hint.clone()),
        }
    }
    pub fn running(&self) -> bool { self.inner.lock().unwrap().status == "running" }
    pub fn repo(&self) -> Option<String> { self.inner.lock().unwrap().repo.clone() }
}

impl Jobs {
    pub fn start(&self, kind: &'static str, repo: Option<String>) -> Arc<Job> {
        let j = Arc::new(Job {
            id: crate::registry::random_id(), kind,
            cancel: Default::default(), done: Default::default(), total: Default::default(),
            inner: Mutex::new(Inner { phase: "Starting".into(), status: "running", error: None, repo }),
        });
        let mut m = self.0.lock().unwrap();
        if m.len() > 200 { m.retain(|_, j| j.running()); }
        m.insert(j.id.clone(), j.clone());
        j
    }
    pub fn get(&self, id: &str) -> Option<Arc<Job>> { self.0.lock().unwrap().get(id).cloned() }
    pub fn for_repo(&self, repo: &str) -> Option<Arc<Job>> {
        self.0.lock().unwrap().values().find(|j| j.running() && j.repo().as_deref() == Some(repo)).cloned()
    }
    pub fn cancel_all(&self) { for j in self.0.lock().unwrap().values() { j.cancel.store(true, Relaxed); } }
}

pub fn cancelled() -> AppError {
    AppError::new(axum::http::StatusCode::CONFLICT, "cancelled", "Cancelled.")
}
