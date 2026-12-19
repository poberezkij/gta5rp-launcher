//! Only typed error categories and known source positions can leave this device.
use crate::{folder, preview};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::PathBuf,
    sync::atomic::{AtomicBool, Ordering},
    thread,
    time::UNIX_EPOCH,
};

mod payload;
mod queue;
mod transport;
use payload::{event, position, report};
pub use queue::consent;
use queue::enqueue;

static ENABLED: AtomicBool = AtomicBool::new(false);
#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub enum Kind {
    RustPanic,
    JavaScriptError,
    UnhandledRejection,
    GameLaunch,
    Connection(Edition, Cause),
    UncleanExit,
    LaunchTimeout,
    UpdateInstall,
    ReleaseCheck,
    ServerList,
    News,
    DevBlog,
    SentryTest,
}
#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub enum Edition {
    Legacy,
    Enhanced,
    Unknown,
}
#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub enum Cause {
    Server,
    Client,
    GameFiles,
    Other,
}
fn classify(command: &str, error: &str) -> Kind {
    let edition = match command.split_once(':').map(|s| s.1) {
        Some("Legacy") => Edition::Legacy,
        Some("Enhanced") => Edition::Enhanced,
        _ => Edition::Unknown,
    };
    let cause = if error.contains("сервер") {
        Cause::Server
    } else if error.contains("RAGE MP") || error.contains("ragemp_v") {
        Cause::Client
    } else if error.contains("GTA V") {
        Cause::GameFiles
    } else {
        Cause::Other
    };
    Kind::Connection(edition, cause)
}
pub fn launch(command: &str, error: &str) -> Option<String> {
    if enabled()
        && !error.contains("уже запущен")
        && !error.contains("отменён в Windows")
        && !error.contains("Идёт запуск")
    {
        capture_id(classify(command, error))
    } else {
        None
    }
}
#[derive(Serialize, Deserialize, PartialEq, Eq, Clone, Debug)]
struct Position {
    file: String,
    line: u32,
    column: u32,
}
#[derive(Serialize, Deserialize)]
struct Report {
    id: String,
    at: u64,
    kind: Kind,
    version: [u32; 3],
    build: Option<u32>,
    frames: Vec<Position>,
}
fn now() -> u64 {
    UNIX_EPOCH.elapsed().unwrap_or_default().as_secs()
}
fn dir() -> PathBuf {
    folder().join("Diagnostics")
}
fn marker() -> PathBuf {
    dir().join("consent-v2")
}
pub fn enabled() -> bool {
    ENABLED.load(Ordering::Acquire)
}

#[track_caller]
pub fn capture(kind: Kind) {
    capture_id(kind);
}
#[track_caller]
pub fn capture_id(kind: Kind) -> Option<String> {
    if !enabled() {
        return None;
    }
    let p = std::panic::Location::caller();
    enqueue(
        kind,
        position(p.file(), p.line(), p.column())
            .into_iter()
            .collect(),
    )
}
pub fn javascript(data: &str) {
    if !enabled() {
        return;
    }
    let Some((kind, locations)) = data.split_once('|') else {
        return;
    };
    let kind = match kind {
        "error" => Kind::JavaScriptError,
        "promise" => Kind::UnhandledRejection,
        _ => return,
    };
    let mut frames = locations
        .split(',')
        .take(6)
        .filter_map(|s| {
            let mut fields = s.split(':');
            position(
                fields.next()?,
                fields.next()?.parse().ok()?,
                fields.next()?.parse().ok()?,
            )
        })
        .collect::<Vec<_>>();
    frames.reverse();
    enqueue(kind, frames);
}

pub fn start() {
    if preview() {
        if std::env::args().any(|a| a == "--verify-sentry") {
            thread::spawn(|| {
                let r = report(
                    Kind::SentryTest,
                    position(file!(), line!(), column!()).into_iter().collect(),
                );
                if event(&r).map(transport::batch()) == Some(0) {
                    let _ = fs::write("sentry-test-id.txt", r.id);
                }
            });
        }
        return;
    }
    // Never replay reports collected under an older disclosure.
    if crate::legal::recorded(&marker(), crate::legal::REPORTS) {
        ENABLED.store(true, Ordering::Release);
    } else {
        let _ = consent(false);
    }
    let old = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        if enabled() {
            enqueue(
                Kind::RustPanic,
                info.location()
                    .and_then(|p| position(p.file(), p.line(), p.column()))
                    .into_iter()
                    .collect(),
            );
        }
        old(info);
    }));
    queue::start();
}
