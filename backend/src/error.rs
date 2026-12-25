use axum::{http::StatusCode, response::{IntoResponse, Response}, Json};

pub type Result<T> = std::result::Result<T, AppError>;

#[derive(Debug, Clone)]
pub struct AppError {
    pub status: StatusCode,
    pub code: &'static str,
    pub message: String,
    /// What the person can do next.
    pub hint: Option<String>,
}

impl AppError {
    pub fn new(status: StatusCode, code: &'static str, message: impl Into<String>) -> Self {
        AppError { status, code, message: message.into(), hint: None }
    }
    pub fn bad(m: impl Into<String>) -> Self { Self::new(StatusCode::BAD_REQUEST, "invalid_request", m) }
    pub fn missing(m: impl Into<String>) -> Self { Self::new(StatusCode::NOT_FOUND, "not_found", m) }
    pub fn denied(m: impl Into<String>) -> Self { Self::new(StatusCode::FORBIDDEN, "not_allowed", m) }
    pub fn conflict(m: impl Into<String>) -> Self { Self::new(StatusCode::CONFLICT, "conflict", m) }
    pub fn internal(m: impl std::fmt::Display) -> Self {
        tracing::error!(error = %redact(&m.to_string()), "internal error");
        Self::new(StatusCode::INTERNAL_SERVER_ERROR, "internal", "The server could not finish this request.")
            .hint("Check the container log for details, then try again.")
    }
    pub fn hint(mut self, h: impl Into<String>) -> Self { self.hint = Some(h.into()); self }
}

impl std::fmt::Display for AppError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result { write!(f, "{}", self.message) }
}
impl std::error::Error for AppError {}

/// Removes `user:secret@` from URLs and absolute paths from messages.
pub fn redact(s: &str) -> String {
    s.split(' ')
        .map(|w| {
            let w = match (w.find("://"), w.rfind('@')) {
                (Some(a), Some(b)) if b > a => format!("{}://[redacted]@{}", &w[..a], &w[b + 1..]),
                _ => w.to_string(),
            };
            let bare = w.trim_start_matches(['\'', '"', '(']);
            if bare.starts_with('/') && bare.len() > 1 { "[path]".to_string() } else { w }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

impl From<git2::Error> for AppError {
    fn from(e: git2::Error) -> Self {
        let msg = redact(e.message());
        match e.code() {
            git2::ErrorCode::NotFound => Self::missing(format!("Git could not find that: {msg}"))
                .hint("The object may not be in this repository, or the clone may be shallow."),
            git2::ErrorCode::Ambiguous => Self::bad("That hash prefix matches more than one object. Use more characters."),
            git2::ErrorCode::InvalidSpec => Self::bad("That is not a valid commit, branch or tag name."),
            _ => {
                tracing::warn!(error = %msg, class = ?e.class(), "git error");
                Self::new(StatusCode::UNPROCESSABLE_ENTITY, "git_error", format!("Git reported a problem: {msg}"))
                    .hint("Refresh the repository. If this continues, run `git fsck` in the source repository.")
            }
        }
    }
}
impl From<rusqlite::Error> for AppError { fn from(e: rusqlite::Error) -> Self { Self::internal(e) } }
impl From<std::io::Error> for AppError { fn from(e: std::io::Error) -> Self { Self::internal(e) } }
impl From<serde_json::Error> for AppError { fn from(e: serde_json::Error) -> Self { Self::internal(e) } }
impl From<tokio::task::JoinError> for AppError { fn from(e: tokio::task::JoinError) -> Self { Self::internal(e) } }

impl IntoResponse for AppError {
    fn into_response(self) -> Response {
        let body = serde_json::json!({"error": {"code": self.code, "message": self.message, "hint": self.hint}});
        (self.status, Json(body)).into_response()
    }
}
