//! Volatile session counters. Never store IPC payloads, command arguments or error text.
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
    LaunchRequested,
    LaunchFailed,
    LaunchCancelled,
    LaunchTimeout,
    GameRunning,
    UpdateChecked,
    UpdateError,
    Downloading,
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
        } else if m["project"].is_array() || m["patches"].is_array() {
            self.record(News);
        }
        if m["checkedPaths"] == true {
            self.record(CheckingGame);
        }
        if !m["cancelled"].is_null() {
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
        let update = if !m["installError"].is_null() {
            InstallError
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
        } else if m["progress"].is_number() {
            Downloading
        } else if m["history"].is_array() {
            UpdateChecked
        } else {
            return;
        };
        self.update = Some(update);
        self.record(update);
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

pub(crate) fn init() {
    LazyLock::force(&SESSION);
}
pub(crate) fn observe(msg: &Value) {
    if let Ok(mut session) = SESSION.lock() {
        session.observe(msg);
    }
}
pub(crate) fn launch(failed: bool) {
    if let Ok(mut session) = SESSION.lock() {
        session.record(if failed {
            Event::LaunchFailed
        } else {
            Event::LaunchRequested
        });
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

fn environment() -> Value {
    let mut mem = MEMORYSTATUSEX {
        dwLength: std::mem::size_of::<MEMORYSTATUSEX>() as u32,
        ..Default::default()
    };
    // SAFETY: initialized buffer with its exact length, accessed only on success.
    let ram = (unsafe { GlobalMemoryStatusEx(&mut mem) } != 0)
        .then(|| band(mem.ullTotalPhys.div_ceil(1 << 30)));
    let build = crate::platform::reg(
        winreg::enums::HKEY_LOCAL_MACHINE,
        r"SOFTWARE\Microsoft\Windows NT\CurrentVersion",
        "CurrentBuildNumber",
    )
    .and_then(|n| n.parse::<u32>().ok());
    json!({"architecture":std::env::consts::ARCH,"windowsBuild":build,"ramGiB":ram,
        "logicalProcessors":std::thread::available_parallelism().ok().map(|n| band(n.get() as u64))})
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
pub(crate) async fn diagnostic_report(window: Window) -> Result<Prepared, &'static str> {
    allowed(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = Guard::enter()?;
        let now = Instant::now();
        let preview = crate::preview();
        let checks = if preview {
            clients(&Value::Null)
        } else {
            clients(&game::checked_paths())
        };
        let config = settings::health();
        let hardware = environment();
        let cache = crate::cache::manage(false).ok();
        let state = window.state::<State>();
        let count = state.servers.lock().ok().map(|s| s.len());
        let mut s = SESSION.lock().map_err(|_| UNAVAILABLE)?;
        s.record(Event::Checked);
        let data = json!({
            "schema":1,"version":crate::VERSION,"safeMode":crate::safe_mode(),
            "environment":hardware,"settings":config,"clients":checks,"cacheBytes":cache,
            "network":{"portal":s.portal.map(|(_,ok)|ok),"ageSeconds":s.portal.map(|(time,_)|time.elapsed().as_secs()),
                "servers":count,"lastPingMs":s.ping},
            "update":s.update,"operations":s.events,
            "performance":{"shellReadyMs":s.ready,"checkMs":now.elapsed().as_millis()}
        });
        let report = Prepared {
            id: uuid::Uuid::new_v4().to_string(),
            text: serde_json::to_string_pretty(&data).map_err(|_| UNAVAILABLE)?,
        };
        s.report = Some(report.clone());
        Ok(report)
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
        return Err(UNAVAILABLE);
    }
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = Guard::enter()?;
        SESSION.lock().map_err(|_| UNAVAILABLE)?.matching(&id)?;
        let path = rfd::FileDialog::new()
            .set_title("Сохранить новый отчёт")
            .set_file_name("5RP-Launcher-diagnostics.json")
            .add_filter("JSON", &["json"])
            .save_file();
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
    fn phase_distinguishes_verification_from_download() {
        let mut s = Session::new();
        for (phase, expected) in [
            ("verify", Event::Verifying),
            ("install", Event::Installing),
            ("restart", Event::Restarting),
        ] {
            s.observe(&json!({"progress": 80, "phase":phase}));
            assert!(s.update == Some(expected));
        }
    }
    #[test]
    fn local_snapshot_excludes_payloads_and_limits_history() {
        let mut s = Session::new();
        let secret = r"C:\Users\Ada\Bearer-SECRET";
        for _ in 0..30 {
            s.observe(&json!({"list":[{"name":secret}], "ping":secret,"ms":8}));
            s.observe(&json!({"installError":secret,"uiStall":secret}));
        }
        let checks = clients(
            &json!({"gameDiagnostics":{"rage":secret,"games":[{"edition":"Legacy","dir":secret,"status":"ready"}]}}),
        );
        assert_eq!(checks["legacy"], "ready");
        assert_eq!(checks["rage"], "unknown");
        assert_eq!(checks.as_object().unwrap().len(), 7);
        assert_eq!(s.events.len(), 20);
        assert_eq!(s.ping, Some("0-60"));
        let text = json!([s.events, checks, s.update]).to_string();
        assert!(!text.contains("Ada") && !text.contains("SECRET"));
    }
    #[test]
    fn preview_is_exact_cancel_is_empty_and_stale_id_is_rejected() {
        let mut s = Session::new();
        s.report = Some(Prepared {
            id: "new".into(),
            text: "{\"schema\":1}".into(),
        });
        s.discard("old");
        assert!(s.matching("old").is_err());
        let report = s.matching("new").unwrap();
        let path = std::env::temp_dir().join(format!("{}.json", uuid::Uuid::new_v4()));
        assert!(!write_report(None, report).unwrap());
        assert!(!path.exists());
        assert!(write_report(Some(&path.with_extension("txt")), report).is_err());
        assert!(write_report(Some(&path), report).unwrap());
        assert!(write_report(Some(&path), report).is_err());
        assert_eq!(std::fs::read_to_string(&path).unwrap(), report.text);
        std::fs::remove_file(path).unwrap();
        s.discard("new");
        assert!(s.matching("new").is_err());
    }
}
