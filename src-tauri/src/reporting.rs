//! Only typed error categories and known source positions can leave this device.
use crate::{folder, preview, VERSION};
use sentry::{
    protocol::{Event, Exception, Frame, Stacktrace},
    Client, ClientOptions, Transport,
};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Arc, Mutex,
    },
    thread,
    time::{Duration, UNIX_EPOCH},
};
use uuid::Uuid;
const DSN:&str="https://cd2d0fb6027c50556306d1e4b1e5a3c5@o4512620814401536.ingest.de.sentry.io/4512620830851152";
const FILES: &[&str] = &[
    "src-tauri/src/cache.rs",
    "src-tauri/src/cache/covers.rs",
    "src-tauri/src/cache/servers.rs",
    "src-tauri/src/commands.rs",
    "src-tauri/src/game.rs",
    "src-tauri/src/game/close.rs",
    "src-tauri/src/game/hardware.rs",
    "src-tauri/src/game/launch.rs",
    "src-tauri/src/game/library.rs",
    "src-tauri/src/lib.rs",
    "src-tauri/src/migration.rs",
    "src-tauri/src/platform.rs",
    "src-tauri/src/portal.rs",
    "src-tauri/src/screenshots.rs",
    "src-tauri/src/updates.rs",
    "src-tauri/src/updates/replace.rs",
    "src-tauri/src/updates/space.rs",
    "ui/app.js",
    "ui/brands.js",
    "ui/core/bridge.js",
    "ui/core/dom.js",
    "ui/core/format.js",
    "ui/core/navigation.js",
    "ui/core/select.js",
    "ui/core/state.js",
    "ui/core/storage.js",
    "ui/domain/changelog.js",
    "ui/domain/hardware.js",
    "ui/domain/launch.js",
    "ui/domain/population.js",
    "ui/domain/preferences.js",
    "ui/domain/remedies.js",
    "src-tauri/src/startup.rs",
    "ui/domain/themes.js",
    "ui/domain/gameStatus.js",
    "ui/domain/transfer.js",
    "ui/events.js",
    "ui/events/game.js",
    "ui/events/news.js",
    "ui/events/updates.js",
    "ui/icons.js",
    "ui/main.js",
    "ui/preview.js",
    "ui/screens/appearance.js",
    "ui/screens/diagnostics.js",
    "ui/screens/news.js",
    "ui/screens/profile.js",
    "ui/screens/releases.js",
    "ui/screens/servers.js",
    "ui/screens/settings.js",
    "ui/screens/updates.js",
    "ui/shell/community.js",
    "ui/shell/desktop.js",
    "ui/shell/intro.js",
    "ui/shell/launch.js",
    "ui/shell/layout.js",
    "ui/shell/notifications.js",
    "ui/shell/winter.js",
    "src-tauri/src/reporting.rs",
];
static ENABLED: AtomicBool = AtomicBool::new(false);
static LOCK: Mutex<()> = Mutex::new(());
static RECENT: Mutex<Vec<(Kind, Vec<Position>, u64)>> = Mutex::new(Vec::new());
static NEXT: AtomicU64 = AtomicU64::new(0);
const TTL: u64 = 7 * 86400;
const LIMIT: usize = 30;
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
fn position(path: &str, line: u32, column: u32) -> Option<Position> {
    let path = path.replace('\\', "/");
    let file = FILES.iter().find(|f| {
        **f == path
            || path.ends_with(&format!("/{f}"))
            || f.strip_prefix("src-tauri/") == Some(path.as_str())
    })?;
    Some(Position {
        file: file.to_string(),
        line,
        column,
    })
}
fn report(kind: Kind, frames: Vec<Position>) -> Report {
    let mut version = [0; 3];
    for (slot, part) in version.iter_mut().zip(VERSION.split('.')) {
        *slot = part.parse().unwrap_or_default()
    }
    Report {
        id: Uuid::new_v4().simple().to_string(),
        at: now(),
        kind,
        version,
        frames,
        build: crate::platform::reg(
            winreg::enums::HKEY_LOCAL_MACHINE,
            r"SOFTWARE\Microsoft\Windows NT\CurrentVersion",
            "CurrentBuildNumber",
        )
        .and_then(|v| v.parse().ok()),
    }
}
fn event(r: &Report) -> Option<Event<'static>> {
    let id = Uuid::parse_str(&r.id).ok()?;
    let mut frames = vec![];
    for p in r.frames.iter().take(8) {
        let safe = position(&p.file, p.line, p.column)?;
        frames.push(Frame {
            filename: Some(safe.file),
            lineno: Some(p.line.into()),
            colno: Some(p.column.into()),
            in_app: Some(true),
            ..Default::default()
        });
    }
    let js = matches!(r.kind, Kind::JavaScriptError | Kind::UnhandledRejection);
    let kind = match r.kind {
        Kind::Connection(_, cause) => format!("Connection.{cause:?}"),
        k => format!("{k:?}"),
    };
    let test = r.kind == Kind::SentryTest;
    let [a, b, c] = r.version;
    let mut event = Event {
        event_id: id,
        timestamp: UNIX_EPOCH.checked_add(Duration::from_secs(r.at))?,
        release: Some(format!("gta5rp-launcher@{a}.{b}.{c}").into()),
        platform: if js { "javascript" } else { "native" }.into(),
        environment: Some(if test { "verification" } else { "production" }.into()),
        level: sentry::Level::Error,
        ..Default::default()
    };
    event.tags.insert(
        "component".into(),
        if js { "webview" } else { "rust" }.into(),
    );
    let stage = match r.kind {
        Kind::Connection(edition, cause) => {
            event.tags.insert("edition".into(), format!("{edition:?}"));
            event.tags.insert("cause".into(), format!("{cause:?}"));
            "launch"
        }
        Kind::LaunchTimeout | Kind::GameLaunch => "launch",
        Kind::ReleaseCheck | Kind::UpdateInstall => "update",
        Kind::DevBlog | Kind::News | Kind::ServerList => "feeds",
        Kind::JavaScriptError | Kind::UnhandledRejection => "interface",
        Kind::UncleanExit => {
            event.level = sentry::Level::Warning;
            "previous_session"
        }
        _ => "runtime",
    };
    event.tags.insert("stage".into(), stage.into());
    if let Some(build) = r.build {
        event.tags.insert("windows_build".into(), build.to_string());
    }
    event.exception.values.push(Exception {
        ty: kind.clone(),
        value: Some(if test {
            "Sentry test error - GTA5RP Launcher".into()
        } else {
            kind
        }),
        stacktrace: (!frames.is_empty()).then_some(Stacktrace {
            frames,
            ..Default::default()
        }),
        ..Default::default()
    });
    Some(event)
}
fn files() -> Vec<PathBuf> {
    queued_files(&dir()).unwrap_or_default()
}
fn queued_files(base: &Path) -> std::io::Result<Vec<PathBuf>> {
    let mut paths = Vec::new();
    let entries = match fs::read_dir(base) {
        Ok(entries) => entries,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(paths),
        Err(e) => return Err(e),
    };
    for entry in entries {
        let entry = entry?;
        let p = entry.path();
        if p.extension().is_some_and(|x| x == "json")
            && p.file_stem()
                .and_then(|x| x.to_str())
                .is_some_and(|x| Uuid::parse_str(x).is_ok())
            && entry.file_type()?.is_file()
        {
            paths.push(p)
        }
    }
    paths.sort_by_key(|p| p.metadata().and_then(|m| m.modified()).ok());
    Ok(paths)
}
fn reset_reports(base: &Path) -> anyhow::Result<()> {
    for name in ["consent-v2", "consent-v1"] {
        let path = base.join(name);
        if path.try_exists()? {
            fs::remove_file(path)?;
        }
    }
    for p in queued_files(base)? {
        fs::remove_file(p)?;
    }
    Ok(())
}

pub fn consent(allow: bool) -> anyhow::Result<()> {
    anyhow::ensure!(!preview());
    let _guard = LOCK
        .lock()
        .map_err(|_| anyhow::anyhow!("Диагностика недоступна"))?;
    if !allow || !enabled() {
        ENABLED.store(false, Ordering::Release);
        if let Ok(mut recent) = RECENT.lock() {
            recent.clear()
        }
        NEXT.store(0, Ordering::Release);
        reset_reports(&dir())?;
        if allow {
            crate::legal::record(&marker(), crate::legal::REPORTS)?;
            ENABLED.store(true, Ordering::Release);
        }
    }
    Ok(())
}
fn read(p: &PathBuf) -> Option<Report> {
    if p.metadata().ok()?.len() > 4096 {
        return None;
    }
    let r: Report = serde_json::from_slice(&fs::read(p).ok()?).ok()?;
    (r.at <= now() && now().saturating_sub(r.at) < TTL && r.kind != Kind::SentryTest).then_some(r)
}
fn queue(kind: Kind, frames: Vec<Position>) -> Option<String> {
    if !enabled() {
        return None;
    }
    let _guard = LOCK.try_lock().ok()?;
    if !enabled() {
        return None;
    }
    if let Ok(mut recent) = RECENT.try_lock() {
        let t = now();
        recent.retain(|(_, _, at)| t.saturating_sub(*at) < 300);
        if recent.len() >= LIMIT || recent.iter().any(|(k, f, _)| *k == kind && *f == frames) {
            return None;
        }
        recent.push((kind, frames.clone(), t));
    }
    let r = report(kind, frames);
    let paths = files();
    for p in &paths {
        if read(p).is_some_and(|old| {
            old.kind == kind && old.frames == r.frames && r.at.saturating_sub(old.at) < 300
        }) {
            return None;
        }
    }
    for path in paths.iter().take(paths.len().saturating_sub(LIMIT - 1)) {
        let _ = fs::remove_file(path);
    }
    fs::write(
        dir().join(format!("{}.json", r.id)),
        serde_json::to_vec(&r).ok()?,
    )
    .ok()?;
    Some(r.id)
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
    queue(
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
    queue(kind, frames);
}
struct Delivery {
    http: reqwest::blocking::Client,
    result: AtomicU64,
}
impl Transport for Delivery {
    fn send_envelope(&self, envelope: sentry::Envelope) {
        let Ok(dsn) = DSN.parse::<sentry::types::Dsn>() else {
            return;
        };
        let mut bytes = Vec::new();
        if envelope.to_writer(&mut bytes).is_err() {
            return;
        }
        if let Ok(res) = self
            .http
            .post(dsn.envelope_api_url())
            .header("X-Sentry-Auth", dsn.to_auth(None).to_string())
            .header("Content-Type", "application/x-sentry-envelope")
            .body(bytes)
            .send()
        {
            let status = res.status();
            let delay = if status.is_success() {
                0
            } else if status.as_u16() == 429 {
                res.headers()
                    .get("retry-after")
                    .and_then(|v| v.to_str().ok()?.parse().ok())
                    .unwrap_or(300_u64)
                    .max(2)
            } else if matches!(status.as_u16(), 400 | 413 | 422) {
                1
            } else {
                120
            };
            self.result.store(delay, Ordering::Release);
        }
    }
}
fn deliver(event: Event<'static>) -> u64 {
    let Ok(http) = reqwest::blocking::Client::builder()
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(8))
        .build()
    else {
        return 120;
    };
    let transport = Arc::new(Delivery {
        http,
        result: AtomicU64::new(120),
    });
    let mut options = ClientOptions::default();
    options.dsn = DSN.parse().ok();
    options.transport = Some(Arc::new(transport.clone()));
    options.default_integrations = false;
    options.send_default_pii = false;
    let client = Client::from_config(options);
    client.capture_event(event, None);
    transport.result.load(Ordering::Acquire)
}
fn drain() {
    if !enabled() || NEXT.load(Ordering::Acquire) > now() {
        return;
    }
    for p in files() {
        if !enabled() {
            break;
        }
        let Some(e) = read(&p).as_ref().and_then(event) else {
            let _ = fs::remove_file(p);
            continue;
        };
        if !enabled() {
            break;
        }
        let delay = deliver(e);
        if delay > 1 {
            NEXT.store(now().saturating_add(delay), Ordering::Release);
            break;
        }
        let _ = fs::remove_file(p);
    }
}
pub fn start() {
    if preview() {
        if std::env::args().any(|a| a == "--verify-sentry") {
            thread::spawn(|| {
                let r = report(
                    Kind::SentryTest,
                    position(file!(), line!(), column!()).into_iter().collect(),
                );
                if event(&r).map(deliver) == Some(0) {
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
            queue(
                Kind::RustPanic,
                info.location()
                    .and_then(|p| position(p.file(), p.line(), p.column()))
                    .into_iter()
                    .collect(),
            );
        }
        old(info);
    }));
    thread::spawn(|| loop {
        drain();
        thread::sleep(Duration::from_secs(20))
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn diagnostic_paths_name_existing_sources_once() {
        let project = Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap();
        let mut seen = std::collections::HashSet::new();
        for &path in FILES {
            assert!(seen.insert(path), "duplicate diagnostic path: {path}");
            assert!(
                project.join(path).is_file(),
                "missing diagnostic source: {path}"
            );
        }
    }

    #[test]
    fn migration_and_revocation_discard_only_local_reports() -> anyhow::Result<()> {
        let base = std::env::temp_dir().join(format!("launcher-diag-{}", Uuid::new_v4()));
        fs::create_dir(&base)?;
        let legacy = base.join("consent-v1");
        let current = base.join("consent-v2");
        let unrelated = base.join("settings.json");
        let queued = base.join(format!("{}.json", Uuid::new_v4().simple()));
        fs::write(&legacy, "yes")?;
        fs::write(&queued, "{}")?;
        fs::write(&unrelated, "{}")?;
        assert!(!crate::legal::recorded(&current, crate::legal::REPORTS));
        reset_reports(&base)?;
        assert!(!legacy.exists() && !queued.exists());
        crate::legal::record(&current, crate::legal::REPORTS)?;
        assert!(crate::legal::recorded(&current, crate::legal::REPORTS));
        assert!(queued_files(&base)?.is_empty());
        fs::write(&queued, "{}")?;
        reset_reports(&base)?;
        assert!(!current.exists() && !queued.exists());
        fs::remove_file(unrelated)?;
        fs::remove_dir(base)?;
        Ok(())
    }
    #[test]
    fn launch_tags_are_closed_enums() {
        let kind = classify("server33:Enhanced", r"Путь C:\Users\Private\ragemp_v.exe");
        let r = report(kind, vec![]);
        let e = event(&r).unwrap();
        assert_eq!(e.tags["stage"], "launch");
        assert_eq!(e.tags["edition"], "Enhanced");
        assert_eq!(e.tags["cause"], "Client");
        let payload = serde_json::to_string(&e).unwrap();
        assert!(!payload.contains("Private") && !payload.contains("server33"));
        assert_ne!(classify("server33:Legacy", "нет сервера"), kind);
    }
    #[test]
    fn strips_paths() {
        let frame = position(r"C:\Users\Private\repo\ui\screens\news.js", 24, 1).unwrap();
        let r = report(Kind::JavaScriptError, vec![frame]);
        let payload = serde_json::to_string(&event(&r).unwrap()).unwrap();
        assert!(payload.contains("ui/screens/news.js"));
        assert!(!payload.contains("Private"));
        assert!(position("file:///C:/Users/Private/passwords", 4, 1).is_none());
    }
    #[test]
    fn rejects_untrusted_frames() {
        let r = report(
            Kind::RustPanic,
            vec![Position {
                file: "secret.txt".into(),
                line: 2,
                column: 3,
            }],
        );
        assert!(event(&r).is_none());
    }
    #[test]
    fn report_destination() {
        let dsn = DSN.parse::<sentry::types::Dsn>().unwrap();
        assert_eq!(dsn.envelope_api_url().scheme(), "https");
        assert!(dsn
            .envelope_api_url()
            .host_str()
            .unwrap()
            .ends_with(".sentry.io"));
        assert!(dsn.secret_key().is_none());
    }
}
