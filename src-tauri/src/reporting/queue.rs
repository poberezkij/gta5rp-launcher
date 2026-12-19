//! A single wake-up covers the whole queue. Drain existing reports on startup
//! and park when empty. No directory polling while the launcher is idle.
use super::{
    dir, enabled, marker, now,
    payload::{event, report},
    transport, Kind, Position, Report, ENABLED,
};
use crate::preview;
use std::{
    fs,
    io::Read,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicU64, Ordering},
        mpsc::{sync_channel, Receiver, SyncSender},
        Mutex, OnceLock,
    },
    thread,
    time::Duration,
};
use uuid::Uuid;

// This lock serializes consent changes, writes and directory snapshots.
static RECENT: Mutex<Vec<(Kind, Vec<Position>, u64)>> = Mutex::new(Vec::new());
static NEXT: AtomicU64 = AtomicU64::new(0);
const TTL: u64 = 7 * 86400;
const LIMIT: usize = 30;
static WAKE: OnceLock<SyncSender<()>> = OnceLock::new();

fn queued_files(base: &Path) -> std::io::Result<Vec<PathBuf>> {
    let mut paths = Vec::new();
    let entries = match fs::read_dir(base) {
        Ok(entries) => entries,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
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
            paths.push((entry.metadata()?.modified().ok(), p))
        }
    }
    paths.sort_by_key(|(modified, _)| *modified);
    Ok(paths.into_iter().map(|(_, p)| p).collect())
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
    let mut recent = RECENT
        .lock()
        .map_err(|_| anyhow::anyhow!("Диагностика недоступна"))?;
    if !allow || !enabled() {
        ENABLED.store(false, Ordering::Release);
        recent.clear();
        NEXT.store(0, Ordering::Release);
        reset_reports(&dir())?;
        if allow {
            crate::legal::record(&marker(), crate::legal::REPORTS)?;
            ENABLED.store(true, Ordering::Release);
        }
    }
    Ok(())
}

fn read(p: &Path, time: u64) -> Option<Report> {
    let mut bytes = Vec::new();
    fs::File::open(p)
        .ok()?
        .take(4097)
        .read_to_end(&mut bytes)
        .ok()?;
    if bytes.len() > 4096 {
        return None;
    }
    let r: Report = serde_json::from_slice(&bytes).ok()?;
    (r.at <= time && time - r.at < TTL && r.kind != Kind::SentryTest).then_some(r)
}

pub(super) fn enqueue(kind: Kind, frames: Vec<Position>) -> Option<String> {
    if !enabled() {
        return None;
    }
    let mut recent = RECENT.try_lock().ok()?;
    if !enabled() {
        return None;
    }
    let t = now();
    recent.retain(|(_, _, at)| t.saturating_sub(*at) < 300);
    if recent.len() >= LIMIT || recent.iter().any(|(k, f, _)| *k == kind && *f == frames) {
        return None;
    }
    let r = report(kind, frames);
    let paths = queued_files(&dir()).ok()?;
    for p in &paths {
        if read(p, r.at).is_some_and(|old| {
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
    recent.push((kind, r.frames, r.at));
    drop(recent);
    if let Some(worker) = WAKE.get() {
        let _ = worker.try_send(());
    }
    Some(r.id)
}

// A transient failure leaves work queued. Never hold the consent or queue
// lock across the network call.
fn drain() -> bool {
    if !enabled() {
        return false;
    }
    if NEXT.load(Ordering::Acquire) > now() {
        return true;
    }
    let paths = {
        let Ok(_guard) = RECENT.lock() else {
            return false;
        };
        let Ok(paths) = queued_files(&dir()) else {
            return true;
        };
        paths
    };
    let mut deliver = transport::batch();
    for p in paths {
        if !enabled() {
            return false;
        }
        let Some(e) = read(&p, now()).as_ref().and_then(event) else {
            let _ = fs::remove_file(p);
            continue;
        };
        if !enabled() {
            return false;
        }
        let delay = deliver(e);
        if delay > 1 {
            NEXT.store(now().saturating_add(delay), Ordering::Release);
            return true;
        }
        let _ = fs::remove_file(p);
    }
    false
}

pub(super) fn start() {
    let (wake, pending) = sync_channel(1);
    if WAKE.set(wake).is_err() {
        return;
    }
    thread::spawn(move || worker(pending, drain, thread::sleep));
}

fn worker(pending: Receiver<()>, mut flush: impl FnMut() -> bool, wait: impl Fn(Duration)) {
    let mut retry = true;
    while retry || pending.recv().is_ok() {
        retry = flush();
        if retry {
            wait(Duration::from_secs(20));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn empty_queue_parks_and_wakeups_coalesce_during_retry() {
        let (wake, pending) = sync_channel(1);
        let mut wake = Some(wake);
        let mut scans = 0;
        let delays = std::cell::Cell::new(0);
        worker(
            pending,
            || {
                scans += 1;
                match scans {
                    1 => {
                        // Idle after startup. Queue one signal for two new reports.
                        let tx = wake.as_ref().unwrap();
                        tx.try_send(()).unwrap();
                        assert!(tx.try_send(()).is_err());
                        false
                    }
                    2 => true,
                    3 => {
                        drop(wake.take());
                        false
                    }
                    _ => panic!("unexpected scan without a new report"),
                }
            },
            |delay| {
                assert_eq!(delay, Duration::from_secs(20));
                delays.set(delays.get() + 1);
            },
        );
        assert_eq!((scans, delays.get()), (3, 1));
    }

    #[test]
    fn startup_with_no_new_reports_never_schedules_a_timer() {
        let (tx, pending) = sync_channel(1);
        drop(tx);
        let mut scans = 0;
        worker(
            pending,
            || {
                scans += 1;
                false
            },
            |_| panic!("idle polling"),
        );
        assert_eq!(scans, 1);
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
    fn bounded_queue_accepts_only_current_non_test_reports() -> anyhow::Result<()> {
        let path = std::env::temp_dir().join(format!("{}.json", Uuid::new_v4().simple()));
        let mut r = report(Kind::News, vec![]);
        fs::write(&path, serde_json::to_vec(&r)?)?;
        assert_eq!(read(&path, r.at).unwrap().id, r.id);
        assert!(read(&path, r.at - 1).is_none());
        assert!(read(&path, r.at + TTL).is_none());
        r.kind = Kind::SentryTest;
        fs::write(&path, serde_json::to_vec(&r)?)?;
        assert!(read(&path, r.at).is_none());
        r.kind = Kind::News;
        let mut bytes = serde_json::to_vec(&r)?;
        bytes.resize(4097, b' ');
        fs::write(&path, bytes)?;
        assert!(read(&path, r.at).is_none());
        fs::remove_file(path)?;
        Ok(())
    }
}
