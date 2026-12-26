//! Volatile session counters. Never store IPC payloads, command arguments or error text.
mod resources;
mod timing;
use crate::{game, settings, State, Window};
use serde::Serialize;
use serde_json::{json, Value};
use std::{
    collections::VecDeque,
    path::Path,
    sync::{
        atomic::{AtomicBool, Ordering},
        LazyLock, Mutex,
    },
    time::Instant,
};
use tauri::Manager;
pub(crate) use timing::Stage;
use windows_sys::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};

static SESSION: LazyLock<Mutex<Session>> = LazyLock::new(|| Mutex::new(Session::new()));
static BUSY: AtomicBool = AtomicBool::new(false);
const UNAVAILABLE: &str = "Проверка недоступна. Повторите попытку.";
const EXPIRED: &str = "Сводка устарела. Обновите её перед сохранением.";
const WRITE_ERROR: &str = "Выберите новое имя файла .json в доступной папке.";

#[derive(Clone, Copy, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
enum Event {
    Ready,
    Offline,
    Servers,
    News,
    NewsError,
    CheckingGame,
    GameStatusUnavailable,
    RageDownload,
    RageConfirm,
    LaunchRequested,
    LaunchFailed,
    LaunchAccessDenied,
    LaunchFileMissing,
    LaunchFileBusy,
    LaunchCancelled,
    LaunchTimeout,
    GameRunning,
    UpdateChecked,
    UpdateError,
    PreviousChecked,
    PreviousError,
    IntegrityChecked,
    Downloading,
    DownloadRetry,
    Verifying,
    Installing,
    Restarting,
    DownloadCancelled,
    Deferred,
    Verified,
    InstallError,
    Stalled,
    Checked,
}
#[derive(Serialize)]
struct Entry {
    at: u64,
    event: Event,
}

#[derive(Clone, Serialize)]
pub(crate) struct Prepared {
    id: String,
    text: String,
}

struct Session {
    since: Instant,
    startup: timing::Startup,
    ready: Option<u64>,
    portal: Option<(Instant, bool)>,
    ping: Option<&'static str>,
    update: Option<Event>,
    events: VecDeque<Entry>,
    report: Option<Prepared>,
}

impl Session {
    fn new() -> Self {
        Self {
            since: Instant::now(),
            startup: timing::Startup::default(),
            ready: None,
            portal: None,
            ping: None,
            update: None,
            events: VecDeque::new(),
            report: None,
        }
    }
    fn record(&mut self, event: Event) {
        if self.events.back().is_some_and(|entry| entry.event == event) {
            return;
        }
        if self.events.len() == 20 {
            self.events.pop_front();
        }
        self.events.push_back(Entry {
            at: self.since.elapsed().as_secs(),
            event,
        });
    }
    fn observe(&mut self, m: &Value) {
        use Event::*;
        if m["shellReady"] == true {
            self.ready
                .get_or_insert(self.since.elapsed().as_millis() as u64);
            self.record(Ready);
        }
        if m["offline"] == true || m["list"].is_array() {
            let ok = m["offline"] != true;
            self.portal = Some((Instant::now(), ok));
            self.ping = None;
            self.record(if ok { Servers } else { Offline });
        }
        if m["ping"].is_string() {
            self.ping = Some(match m["ms"].as_u64() {
                None => "timeout",
                Some(0..=60) => "0-60",
                Some(61..=150) => "61-150",
                _ => "151+",
            });
        }
        if m["unavailable"].is_string() {
            self.record(NewsError);
        } else if m["news"].is_array() || m["project"].is_array() || m["patches"].is_array() {
            self.record(News);
        }
        if m["checkedPaths"] == true {
            self.record(CheckingGame);
        }
        if m["gameStatusUnavailable"] == true {
            self.record(GameStatusUnavailable);
        }
        match m["rageSetupStage"].as_str() {
            Some("download") => self.record(RageDownload),
            Some("confirm") => self.record(RageConfirm),
            _ => {}
        }
        if m["cancelled"].is_string() {
            self.record(LaunchCancelled);
        }
        if m["timedOut"] == true {
            self.record(LaunchTimeout);
        }
        if matches!(m["game"].as_str(), Some("Legacy" | "Enhanced")) {
            self.record(GameRunning);
        }
        if m["uiStall"].is_string() {
            self.record(Stalled);
        }
        let event = if m["installError"].is_string() {
            InstallError
        } else if m["previousError"].is_string() {
            PreviousError
        } else if m["previousPatch"].is_string() {
            PreviousChecked
        } else if m.get("integrity") == Some(&Value::Null) {
            IntegrityChecked
        } else if m["releaseError"] == true || m["unsigned"] == true {
            UpdateError
        } else if m["downloadCancelled"] == true {
            DownloadCancelled
        } else if m["packageReady"] == true {
            Verified
        } else if m["installDeferred"].is_string() {
            Deferred
        } else if m["phase"] == "verify" {
            Verifying
        } else if m["phase"] == "install" {
            Installing
        } else if m["phase"] == "restart" {
            Restarting
        } else if m["phase"] == "retry" {
            DownloadRetry
        } else if m["progress"].is_number() {
            Downloading
        } else if m["history"].is_array() {
            UpdateChecked
        } else {
            return;
        };
        // Keep the summary compatible with Center.svelte while retaining the reason in the log.
        self.update = Some(match event {
            IntegrityChecked | PreviousChecked => UpdateChecked,
            PreviousError => UpdateError,
            DownloadRetry => Downloading,
            _ => event,
        });
        self.record(event);
    }
    fn prepare(
        &mut self,
        paths: &Value,
        config: &Value,
        hardware: Environment,
        cache: Option<u64>,
        count: Option<usize>,
        check_ms: u128,
    ) -> Result<Prepared, &'static str> {
        self.record(Event::Checked);
        let data = json!({
            "schema":1,"version":crate::VERSION,"safeMode":crate::safe_mode(),
            "environment":{"architecture":std::env::consts::ARCH,"windowsBuild":hardware.windows_build,
                "ramGiB":hardware.ram_gib.map(band),"logicalProcessors":hardware.logical_processors.map(band)},
            "settings":{"schema":config["schema"],"primary":config["primary"],"backup":config["backup"]},
            "clients":clients(paths),"cacheBytes":cache,
            "network":{"portal":self.portal.map(|(_,ok)|ok),"ageSeconds":self.portal.map(|(time,_)|time.elapsed().as_secs()),
                "servers":count,"lastPingMs":self.ping},
            "update":self.update,"operations":self.events,
            "performance":{"shellReadyMs":self.ready,"checkMs":check_ms,
                "startup":self.startup,"resources":hardware.resources}
        });
        let report = Prepared {
            id: uuid::Uuid::new_v4().to_string(),
            text: serde_json::to_string_pretty(&data).map_err(|_| UNAVAILABLE)?,
        };
        self.report = Some(report.clone());
        Ok(report)
    }

    fn matching(&self, id: &str) -> Result<&Prepared, &'static str> {
        self.report.as_ref().filter(|r| r.id == id).ok_or(EXPIRED)
    }
    fn discard(&mut self, id: &str) {
        if self.matching(id).is_ok() {
            self.report = None;
        }
    }
}

pub(crate) fn init(started: Instant) {
    if let Ok(mut session) = SESSION.lock() {
        session.since = started;
    }
}
pub(crate) fn mark(stage: Stage) {
    if let Ok(mut session) = SESSION.lock() {
        let ms = session.since.elapsed().as_millis() as u64;
        session.startup.mark(stage, ms);
    }
}
pub(crate) fn observe(msg: &Value) {
    if let Ok(mut session) = SESSION.lock() {
        session.observe(msg);
    }
}
fn launch_event(error: Option<&anyhow::Error>) -> Event {
    use windows_sys::Win32::Foundation::{
        ERROR_ACCESS_DENIED, ERROR_CANCELLED, ERROR_FILE_NOT_FOUND, ERROR_PATH_NOT_FOUND,
        ERROR_SHARING_VIOLATION,
    };
    let Some(error) = error else {
        return Event::LaunchRequested;
    };
    match error
        .downcast_ref::<std::io::Error>()
        .and_then(std::io::Error::raw_os_error)
        .and_then(|code| u32::try_from(code).ok())
    {
        Some(ERROR_CANCELLED) => Event::LaunchCancelled,
        Some(ERROR_ACCESS_DENIED) => Event::LaunchAccessDenied,
        Some(ERROR_FILE_NOT_FOUND | ERROR_PATH_NOT_FOUND) => Event::LaunchFileMissing,
        Some(ERROR_SHARING_VIOLATION) => Event::LaunchFileBusy,
        _ => Event::LaunchFailed,
    }
}

pub(crate) fn launch(error: Option<&anyhow::Error>) {
    if let Ok(mut session) = SESSION.lock() {
        session.record(launch_event(error));
    }
}

fn component(value: &Value) -> &'static str {
    match value.as_str() {
        Some("ready") => "ready",
        Some("missing") => "missing",
        Some("incomplete") => "incomplete",
        _ => "unknown",
    }
}
fn clients(paths: &Value) -> Value {
    let data = &paths["gameDiagnostics"];
    let status = |group: &str, key: &str, name: &str| {
        data[group]
            .as_array()
            .and_then(|list| list.iter().find(|v| v[key] == name))
            .map_or("unknown", |v| component(&v["status"]))
    };
    json!({
        "legacy":status("games","edition","Legacy"), "enhanced":status("games","edition","Enhanced"),
        "rage":component(&data["rage"]), "updater":component(&data["updater"]),
        "steam":status("stores","name","Steam"), "epic":status("stores","name","Epic"),
        "rockstar":status("stores","name","Rockstar")
    })
}

fn band(n: u64) -> &'static str {
    match n {
        0..=4 => "1-4",
        5..=8 => "5-8",
        9..=16 => "9-16",
        17..=32 => "17-32",
        _ => "33+",
    }
}

struct Environment {
    windows_build: Option<u32>,
    ram_gib: Option<u64>,
    logical_processors: Option<u64>,
    resources: resources::Sample,
}

fn environment(measure: bool) -> Environment {
    let mut mem = MEMORYSTATUSEX {
        dwLength: std::mem::size_of::<MEMORYSTATUSEX>() as u32,
        ..Default::default()
    };
    // SAFETY: initialized buffer with its exact length, accessed only on success.
    let ram = (unsafe { GlobalMemoryStatusEx(&mut mem) } != 0)
        .then(|| mem.ullTotalPhys.div_ceil(1 << 30));
    let build = crate::platform::reg(
        winreg::enums::HKEY_LOCAL_MACHINE,
        r"SOFTWARE\Microsoft\Windows NT\CurrentVersion",
        "CurrentBuildNumber",
    )
    .and_then(|n| n.parse::<u32>().ok());
    Environment {
        windows_build: build,
        ram_gib: ram,
        logical_processors: std::thread::available_parallelism()
            .ok()
            .map(|n| n.get() as u64),
        resources: resources::sample(measure),
    }
}

fn allowed(window: &Window) -> Result<(), &'static str> {
    if window.label() != "main" || !window.state::<State>().accepted.load(Ordering::Acquire) {
        return Err(UNAVAILABLE);
    }
    Ok(())
}

struct Guard;
impl Guard {
    fn enter() -> Result<Self, &'static str> {
        if BUSY.swap(true, Ordering::AcqRel) {
            Err("Дождитесь текущей проверки.")
        } else {
            Ok(Self)
        }
    }
}
impl Drop for Guard {
    fn drop(&mut self) {
        BUSY.store(false, Ordering::Release);
    }
}

#[tauri::command]
pub(crate) async fn diagnostic_report(
    window: Window,
    measure: Option<bool>,
) -> Result<Prepared, &'static str> {
    allowed(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = Guard::enter()?;
        let now = Instant::now();
        let paths = if crate::preview() {
            Value::Null
        } else {
            game::checked_paths()
        };
        let config = json!(settings::health());
        let cache = crate::cache::manage(false).ok();
        let hardware = environment(measure.unwrap_or(false));
        allowed(&window)?;
        let state = window.state::<State>();
        let count = state.servers.lock().ok().map(|s| s.len());
        let mut s = SESSION.lock().map_err(|_| UNAVAILABLE)?;
        s.prepare(
            &paths,
            &config,
            hardware,
            cache,
            count,
            now.elapsed().as_millis(),
        )
    })
    .await
    .map_err(|_| UNAVAILABLE)?
}

fn write_report(path: Option<&Path>, report: &Prepared) -> Result<bool, &'static str> {
    let Some(path) = path else { return Ok(false) };
    if !path
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("json"))
    {
        return Err(WRITE_ERROR);
    }
    settings::write_atomic(path, report.text.as_bytes(), false).map_err(|_| WRITE_ERROR)?;
    Ok(true)
}

#[tauri::command]
pub(crate) async fn diagnostic_save(window: Window, id: String) -> Result<bool, &'static str> {
    allowed(&window)?;
    if crate::preview() {
        return Err("Сохранение отключено в предпросмотре");
    }
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = Guard::enter()?;
        SESSION.lock().map_err(|_| UNAVAILABLE)?.matching(&id)?;
        let path = rfd::FileDialog::new()
            .set_title("Сохранить новый отчёт")
            .set_file_name("5RP-Launcher-diagnostics.json")
            .add_filter("JSON", &["json"])
            .save_file();
        allowed(&window)?;
        let report = SESSION
            .lock()
            .map_err(|_| UNAVAILABLE)?
            .matching(&id)?
            .clone();
        write_report(path.as_deref(), &report)
    })
    .await
    .map_err(|_| UNAVAILABLE)?
}

#[tauri::command]
pub(crate) fn diagnostic_close(window: Window, id: String) -> Result<(), &'static str> {
    allowed(&window)?;
    SESSION.lock().map_err(|_| UNAVAILABLE)?.discard(&id);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn launch_errors_use_only_known_windows_codes_and_preserve_consent_cancellation() {
        use windows_sys::Win32::Foundation::{
            ERROR_ACCESS_DENIED, ERROR_CANCELLED, ERROR_FILE_NOT_FOUND, ERROR_PATH_NOT_FOUND,
            ERROR_SHARING_VIOLATION,
        };
        let error = |code| {
            anyhow::Error::from(std::io::Error::from_raw_os_error(code as i32)).context("installer")
        };
        assert!(launch_event(None) == Event::LaunchRequested);
        assert!(
            launch_event(Some(&anyhow::anyhow!("Access denied (os error 5)")))
                == Event::LaunchFailed
        );
        for (code, expected) in [
            (ERROR_ACCESS_DENIED, "launchAccessDenied"),
            (ERROR_FILE_NOT_FOUND, "launchFileMissing"),
            (ERROR_PATH_NOT_FOUND, "launchFileMissing"),
            (ERROR_SHARING_VIOLATION, "launchFileBusy"),
            (9999, "launchFailed"),
        ] {
            assert_eq!(json!(launch_event(Some(&error(code)))), expected);
        }
        assert!(launch_event(Some(&error(ERROR_CANCELLED))) == Event::LaunchCancelled);
    }

    #[test]
    fn recovery_result_replaces_stale_error_and_retry_keeps_download_status() {
        let mut s = Session::new();
        for (msg, status, event) in [
            (
                json!({"installError":"test"}),
                "installError",
                "installError",
            ),
            (
                json!({"integrity":null}),
                "updateChecked",
                "integrityChecked",
            ),
            (
                json!({"previousError":"test"}),
                "updateError",
                "previousError",
            ),
            (
                json!({"previousPatch":"0.8.1","localBackup":true}),
                "updateChecked",
                "previousChecked",
            ),
            (
                json!({"progress":25,"phase":"retry"}),
                "downloading",
                "downloadRetry",
            ),
        ] {
            s.observe(&msg);
            assert_eq!(json!(s.update), status);
            assert_eq!(json!(s.events.back().unwrap().event), event);
        }
    }

    #[test]
    fn setup_and_unavailable_game_status_are_visible_without_launch_failure() {
        let mut s = Session::new();
        s.observe(&json!({"rageSetupStage":"download"}));
        s.observe(&json!({"rageSetupStage":"confirm"}));
        s.observe(&json!({"gameStatusUnavailable":true}));
        s.observe(&json!({"gameStatusUnavailable":true}));
        s.observe(&json!({"game":"Legacy"}));
        let events: Vec<_> = s.events.iter().map(|entry| entry.event).collect();
        assert_eq!(
            json!(events),
            json!([
                "rageDownload",
                "rageConfirm",
                "gameStatusUnavailable",
                "gameRunning"
            ])
        );
        assert!(s.update.is_none());
    }

    #[test]
    fn phase_distinguishes_verification_from_download() {
        let mut s = Session::new();
        for (msg, expected) in [
            (json!({"history":[],"unsigned":false}), Event::UpdateChecked),
            (json!({"history":[],"unsigned":true}), Event::UpdateError),
            (json!({"releaseError":true}), Event::UpdateError),
            (json!({"progress":0,"phase":"download"}), Event::Downloading),
            (json!({"downloadCancelled":true}), Event::DownloadCancelled),
            (json!({"progress":100,"phase":"verify"}), Event::Verifying),
            (
                json!({"installDeferred":"1.0.0","packageReady":true}),
                Event::Verified,
            ),
            (json!({"installDeferred":"1.0.0"}), Event::Deferred),
            (json!({"progress":100,"phase":"install"}), Event::Installing),
            (json!({"progress":100,"phase":"restart"}), Event::Restarting),
        ] {
            s.observe(&msg);
            assert!(s.update == Some(expected));
        }
    }

    #[test]
    fn portal_refresh_resets_ping_and_history_keeps_last_twenty_changes() {
        let mut s = Session::new();
        s.record(Event::Ready);
        for _ in 0..10 {
            s.observe(&json!({"list":[]}));
            s.observe(&json!({"list":[]}));
            s.observe(&json!({"ping":"test","ms":150}));
            assert_eq!(s.ping, Some("61-150"));
            s.observe(&json!({"offline":true,"snapshot":{"rows":[]}}));
        }
        assert_eq!(s.events.len(), 20);
        assert!(s.events.front().unwrap().event == Event::Servers);
        assert!(matches!(s.portal, Some((_, false))));
        assert!(s.ping.is_none());
        s.observe(&json!({"list":[]}));
        s.observe(&json!({"ping":"test","ms":null}));
        assert_eq!(s.ping, Some("timeout"));
    }

    #[test]
    fn full_preview_contains_only_allowed_fields() {
        let mut s = Session::new();
        let secret = r"C:\Users\Fixture\PRIVATE";
        s.observe(&json!({"shellReady":true, "version":secret}));
        s.observe(&json!({"list":[{"name":secret,"host":secret}], "news":[{"title":secret}]}));
        s.observe(&json!({"ping":secret,"ms":8}));
        s.observe(&json!({"unavailable":"project","project":[{"title":secret}],"cached":secret}));
        s.observe(&json!({"game":"","cancelled":secret,"waitId":secret}));
        s.observe(&json!({"history":[{"body":secret}],"releaseSource":secret}));
        s.observe(&json!({"progress":80,"phase":"download","downloadId":secret,"source":secret}));
        s.observe(&json!({"installError":secret,"uiStall":secret}));
        let paths = json!({"paths":{"ragePath":secret},"games":[{"dir":secret}],"gameDiagnostics":{
            "rage":secret,"updater":"incomplete",
            "games":[{"edition":"Legacy","dir":secret,"status":"ready"},{"edition":"Enhanced","status":"missing"}],
            "stores":[{"name":"Steam","status":"ready"},{"name":"Epic","status":secret},{"name":"Rockstar","status":"missing"}]
        }});
        let config = json!({"schema":1,"primary":"invalid","backup":"valid","token":secret,"values":{"user":secret}});
        let hardware = Environment {
            windows_build: Some(22631),
            ram_gib: Some(14),
            logical_processors: Some(6),
            resources: resources::Sample::Measured {
                processes: 4,
                private_mib: 128,
                cpu_percent: 1.5,
                interval_ms: 500,
            },
        };
        let report = s
            .prepare(&paths, &config, hardware, Some(512), Some(1), 15)
            .unwrap();
        assert!(!report.text.contains("PRIVATE") && !report.text.contains(&report.id));
        let data: Value = serde_json::from_str(&report.text).unwrap();
        let age = data["network"]["ageSeconds"].as_u64().unwrap();
        let expected = [
            "ready",
            "servers",
            "news",
            "newsError",
            "launchCancelled",
            "updateChecked",
            "downloading",
            "stalled",
            "installError",
            "checked",
        ];
        assert_eq!(s.events.len(), expected.len());
        for (entry, code) in s.events.iter().zip(expected) {
            assert_eq!(json!(entry), json!({"at":entry.at,"event":code}));
        }
        assert_eq!(
            data,
            json!({
                "schema":1, "version":crate::VERSION, "safeMode":crate::safe_mode(),
                "environment":{"architecture":std::env::consts::ARCH,"windowsBuild":22631,"ramGiB":"9-16","logicalProcessors":"5-8"},
                "settings":{"schema":1,"primary":"invalid","backup":"valid"},
                "clients":{"legacy":"ready","enhanced":"missing","rage":"unknown","updater":"incomplete",
                    "steam":"ready","epic":"unknown","rockstar":"missing"},
                "cacheBytes":512,"network":{"portal":true,"ageSeconds":age,"servers":1,"lastPingMs":"0-60"},
                "update":"installError","operations":s.events,
                "performance":{"shellReadyMs":s.ready.unwrap(),"checkMs":15,
                    "startup":{"coreReadyMs":null,"windowStartMs":null,"windowReadyMs":null,"frontendReadyMs":null},
                    "resources":{"status":"measured","processes":4,"privateMiB":128,"cpuPercent":1.5,"intervalMs":500}}
            })
        );
    }

    #[test]
    fn preview_is_exact_cancel_is_empty_and_stale_id_is_rejected() {
        let mut s = Session::new();
        let mut check = |ms| {
            s.prepare(
                &Value::Null,
                &json!({"schema":1,"primary":"missing","backup":"missing"}),
                Environment {
                    windows_build: None,
                    ram_gib: None,
                    logical_processors: None,
                    resources: resources::Sample::NotRequested,
                },
                None,
                None,
                ms,
            )
            .unwrap()
        };
        let old = check(1);
        let new = check(2);
        s.discard(&old.id);
        assert!(s.matching(&old.id).is_err());
        let report = s.matching(&new.id).unwrap();
        let path = std::env::temp_dir().join(format!("{}.json", uuid::Uuid::new_v4()));
        assert!(!write_report(None, report).unwrap());
        assert!(!path.exists());
        assert!(write_report(Some(&path.with_extension("txt")), report).is_err());
        assert!(write_report(Some(&path), report).unwrap());
        assert_eq!(write_report(Some(&path), &old), Err(WRITE_ERROR));
        assert_eq!(std::fs::read_to_string(&path).unwrap(), new.text);
        std::fs::remove_file(path).unwrap();
        s.discard(&new.id);
        assert!(s.matching(&new.id).is_err());
    }
}
