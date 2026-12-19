//! A missing clean exit is a hint, not proof of a crash. Recover after two incomplete boots or a sustained UI stall.
use crate::{folder, preview, reporting, updates};
use std::{
    fs,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
    time::{Duration, Instant},
};

// Store only fixed categories. Never persist IPC payloads, local paths or server names.
const ACTIONS: &[&str] = &[
    "ожидание",
    "запуск игры",
    "проверка путей",
    "обновления",
    "список серверов",
    "новости",
    "параметры окна",
    "диагностика",
    "запуск интерфейса",
];
static LAST: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
static INTERRUPTED: std::sync::OnceLock<usize> = std::sync::OnceLock::new();

fn category(command: &str) -> Option<usize> {
    Some(match command.split(':').next()? {
        key if key.starts_with("server") => 1,
        "pickGame" | "pickRage" | "choose" | "scan" | "checkPaths" => 2,
        "history" | "manualHistory" | "previousRelease" | "repair" | "recover" | "install"
        | "installAfter" => 3,
        "refresh" => 4,
        "excerpt" | "projects" | "devRefresh" => 5,
        "drag" | "scale" | "tray" | "min" | "max" | "close" => 6,
        "system" | "saveDiagnostic" | "clearCache" => 7,
        "ready" => 8,
        _ => return None,
    })
}

pub(crate) fn note(command: &str) {
    if let Some(code) = category(command) {
        LAST.store(code, Ordering::Relaxed);
    }
}
pub(crate) fn interrupted() -> Option<&'static str> {
    INTERRUPTED
        .get()
        .and_then(|code| ACTIONS.get(*code))
        .copied()
}

#[derive(Debug, PartialEq)]
enum Boot {
    Starting(u8),
    Hung(usize),
}

fn path() -> std::path::PathBuf {
    folder().join("startup-v1")
}
fn save(count: impl std::fmt::Display) {
    if !preview() {
        let _ = fs::create_dir_all(folder());
        let _ = fs::write(path(), format!("{} {count}", std::process::id()));
    }
}
fn previous(text: &str, restarting: bool) -> Option<Boot> {
    if restarting {
        return None;
    }
    let (pid, count) = text.split_once(' ')?;
    pid.parse::<u32>().ok()?;
    match count {
        "hung" => Some(Boot::Hung(0)),
        value if value.starts_with("hung ") => {
            let code = value.strip_prefix("hung ")?.parse::<usize>().ok()?;
            (code < ACTIONS.len()).then_some(Boot::Hung(code))
        }
        _ => count.parse().ok().map(Boot::Starting),
    }
}
pub fn begin() -> bool {
    if preview() {
        return false;
    }
    let prior = previous(
        &fs::read_to_string(path()).unwrap_or_default(),
        updates::restarting(),
    );
    if let Some(Boot::Hung(code)) = prior {
        let _ = INTERRUPTED.set(code);
    }
    let count = match prior {
        Some(Boot::Starting(n)) => n,
        _ => 0,
    };
    save(count.saturating_add(1));
    if prior.is_some() {
        reporting::capture(reporting::Kind::UncleanExit);
    }
    matches!(prior, Some(Boot::Hung(_)))
        || count >= 2
        || std::env::args().any(|a| a == "--safe-mode")
}
pub fn ready() {
    save(0);
}
fn owns_record() -> bool {
    fs::read_to_string(path()).is_ok_and(|v| v.starts_with(&format!("{} ", std::process::id())))
}
pub fn finish() {
    if preview() {
        return;
    }
    // During an upgrade the child owns the record before the parent exits.
    if owns_record() {
        let _ = fs::remove_file(path());
    }
}

// Probe the native message loop from the existing poller. At most one callback
// can be queued, even if the UI is stuck. No network traffic or per-tick I/O.
#[derive(Default)]
pub(crate) struct Responsiveness {
    pending: Arc<AtomicBool>,
    last: Option<Instant>,
    stalled: Duration,
    marked: bool,
    action: usize,
}
impl Responsiveness {
    fn sample(&mut self, now: Instant, active: bool) -> Option<bool> {
        let elapsed = self.last.take().map(|t| now.duration_since(t));
        if active {
            self.last = Some(now);
        }
        // A sleeping PC or a blocked poller is not evidence against the UI.
        self.stalled = match elapsed {
            Some(dt)
                if active
                    && dt <= Duration::from_secs(5)
                    && self.pending.load(Ordering::Acquire) =>
            {
                self.stalled + dt
            }
            _ => Duration::ZERO,
        };
        let hung = self.stalled >= Duration::from_secs(10);
        if self.marked == hung {
            return None;
        }
        self.marked = hung;
        Some(hung)
    }

    pub(crate) fn check(&mut self, window: &crate::Window, active: bool) {
        let duration = self.stalled.as_secs();
        if let Some(hung) = self.sample(Instant::now(), active) {
            // Avoid touching an upgrade child's or an already closed window's record.
            if owns_record() {
                if hung {
                    self.action = LAST.load(Ordering::Relaxed);
                    save(format!("hung {}", self.action));
                } else {
                    save(0);
                    if !self.pending.load(Ordering::Acquire) {
                        crate::send(
                            window,
                            serde_json::json!({"uiStall": ACTIONS[self.action], "seconds": duration}),
                        );
                    }
                }
            }
        }
        if active && !self.pending.swap(true, Ordering::AcqRel) {
            let pending = self.pending.clone();
            if window
                .run_on_main_thread(move || pending.store(false, Ordering::Release))
                .is_err()
            {
                self.pending.store(false, Ordering::Release);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn slow_ui_must_remain_stuck_to_trigger_recovery() {
        let mut probe = Responsiveness::default();
        let now = Instant::now();
        let tick = |t| now + Duration::from_millis(t * 2500u64);
        assert_eq!(probe.sample(tick(0), true), None);
        probe.pending.store(true, Ordering::Release);
        for i in 1..4 {
            assert_eq!(probe.sample(tick(i), true), None);
        }
        assert_eq!(probe.sample(tick(4), true), Some(true));
        assert_eq!(probe.sample(tick(5), true), None);
        probe.pending.store(false, Ordering::Release);
        assert_eq!(probe.sample(tick(6), true), Some(false));
        assert_eq!(probe.sample(tick(7), true), None);
    }
    #[test]
    fn sleep_and_inactive_windows_break_the_streak() {
        let mut probe = Responsiveness::default();
        let now = Instant::now();
        probe.pending.store(true, Ordering::Release);
        for t in [0, 3, 6, 9, 61, 64, 67, 70, 73, 76] {
            assert_eq!(probe.sample(now + Duration::from_secs(t), t != 70), None);
        }
        assert_eq!(previous("987 hung", false), Some(Boot::Hung(0)));
        assert_eq!(previous("987 hung", true), None);
        assert_eq!(previous("bad hung", false), None);
    }
    #[test]
    fn stall_metadata_is_bounded_and_excludes_arguments() {
        assert_eq!(previous("987 hung 1", false), Some(Boot::Hung(1)));
        assert_eq!(previous("987 hung 1", true), None);
        assert_eq!(previous("987 hung 100", false), None);
        assert_eq!(previous("987 hung path", false), None);
        assert_eq!(category("server5:Legacy"), Some(1));
        assert_eq!(category("excerpt:some-id"), Some(5));
        assert_eq!(category("ping:host"), None);
        assert_eq!(category("jsFault:message"), None);
    }
    #[test]
    fn legacy_boot_records() {
        assert_eq!(previous("987 2", false), Some(Boot::Starting(2)));
        assert_eq!(previous("987 0", false), Some(Boot::Starting(0)));
        assert_eq!(previous("987 2", true), None);
        assert_eq!(previous("broken", false), None);
    }
}
