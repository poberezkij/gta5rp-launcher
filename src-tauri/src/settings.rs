//! Device-local preferences only. No path, permission, receipt or session is imported.
use crate::{folder, platform, preview, State, Window};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};
use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Write};
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Mutex;
use tauri::Manager;
use windows_sys::Win32::Storage::FileSystem::{
    MoveFileExW, MOVEFILE_REPLACE_EXISTING, MOVEFILE_WRITE_THROUGH,
};

#[derive(Default)]
struct SaveStatus {
    pending: AtomicUsize,
    failed: AtomicBool,
}

impl SaveStatus {
    fn begin(&self) {
        self.pending.fetch_add(1, Ordering::AcqRel);
    }

    fn finish(&self, success: bool) {
        self.failed.store(!success, Ordering::Release);
        self.pending.fetch_sub(1, Ordering::AcqRel);
    }

    fn needs_confirmation(&self) -> bool {
        self.pending.load(Ordering::Acquire) != 0 || self.failed.load(Ordering::Acquire)
    }
}

static SAVES: SaveStatus = SaveStatus {
    pending: AtomicUsize::new(0),
    failed: AtomicBool::new(false),
};

pub(crate) fn needs_confirmation() -> bool {
    SAVES.needs_confirmation()
}

const SCHEMA: u32 = 1;
const MAX_SIZE: usize = 64 * 1024;
const MAX_SAFE: u64 = 9_007_199_254_740_991;
const PRIMARY: &str = "settings.json";
const BACKUP: &str = "settings.previous.json";
const IO_ERROR: &str = "Не удалось прочитать или сохранить локальные настройки";
const INVALID: &str = "Некорректные настройки";
const TOO_LARGE: &str = "Файл настроек слишком большой для этой версии лаунчера";
const FUTURE: &str = "Настройки созданы более новой версией лаунчера";
const RECHECK: &str = "Проверьте резервную копию ещё раз";
type Values = BTreeMap<String, String>;
type Result<T> = std::result::Result<T, &'static str>;

// The lock also serializes read/compare/replace across outstanding IPC calls.
// Previews use process-local state and never touch the user's files.
static STORE: Mutex<Store> = Mutex::new(Store {
    memory: None,
    pending: None,
});

#[derive(Default)]
struct Store {
    memory: Option<Snapshot>,
    pending: Option<(String, Originals)>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Snapshot {
    schema: u32,
    revision: u64,
    values: Values,
    #[serde(skip_deserializing, skip_serializing_if = "is_false")]
    recovered: bool,
}

fn is_false(value: &bool) -> bool {
    !value
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Threshold {
    id: String,
    count: u64,
}

fn server(id: &str) -> bool {
    id.strip_prefix("server")
        .is_some_and(|s| (1..=6).contains(&s.len()) && s.bytes().all(|c| c.is_ascii_digit()))
}

fn allowed(key: &str, value: &str) -> bool {
    match key {
        "skin" => matches!(value, "original" | "oled" | "white"),
        "onClose" => matches!(value, "tray" | "exit"),
        "afterLaunch" => matches!(value, "open" | "min" | "tray"),
        "scale" => matches!(value, "90" | "100" | "110" | "120"),
        "motion" => matches!(value, "true" | "false" | "system"),
        "season" => matches!(value, "auto" | "off" | "on"),
        "snowDensity" => matches!(value, "normal" | "heavy" | "soft"),
        "check" | "intro" | "glass" | "alerts" | "ping" | "developerSettings" => {
            matches!(value, "true" | "false")
        }
        "server" => server(value),
        "favorites" | "watchSlots" => {
            serde_json::from_str::<Vec<String>>(value).is_ok_and(|list| {
                let mut seen = HashSet::new();
                list.len() <= 64 && list.iter().all(|id| server(id) && seen.insert(id))
            })
        }
        "slotThresholds" => serde_json::from_str::<Vec<Threshold>>(value).is_ok_and(|list| {
            let mut seen = HashSet::new();
            list.len() <= 64
                && list.iter().all(|t| {
                    server(&t.id) && seen.insert(&t.id) && (1..=MAX_SAFE).contains(&t.count)
                })
        }),
        _ if key == "edition" || key.strip_prefix("gameFor.").is_some_and(server) => {
            matches!(value, "Legacy" | "Enhanced")
        }
        _ => false,
    }
}

fn valid(values: &Values) -> bool {
    values.len() <= 256 && values.iter().all(|(k, v)| v.len() <= 4096 && allowed(k, v))
}

fn read_bytes(path: &Path) -> Result<Option<Vec<u8>>> {
    match path.symlink_metadata() {
        Ok(meta) if !meta.is_file() => return Err(IO_ERROR),
        Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(IO_ERROR),
        _ => {}
    }
    let file = match File::open(path) {
        Ok(file) => file,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(_) => return Err(IO_ERROR),
    };
    let mut bytes = Vec::new();
    file.take(MAX_SIZE as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| IO_ERROR)?;
    if bytes.len() > MAX_SIZE {
        // An unreadable schema may belong to a newer version. Never overwrite it on recovery.
        return Err(TOO_LARGE);
    }
    Ok(Some(bytes))
}

fn parse(bytes: &[u8]) -> Result<Snapshot> {
    let raw: serde_json::Value = serde_json::from_slice(bytes).map_err(|_| INVALID)?;
    if raw["schema"]
        .as_f64()
        .is_some_and(|v| v > f64::from(SCHEMA))
    {
        return Err(FUTURE);
    }
    let snapshot: Snapshot = serde_json::from_value(raw).map_err(|_| INVALID)?;
    if snapshot.schema != SCHEMA
        || !(1..=MAX_SAFE).contains(&snapshot.revision)
        || !valid(&snapshot.values)
    {
        return Err(INVALID);
    }
    Ok(snapshot)
}

fn read_file(path: &Path) -> Result<Option<Snapshot>> {
    read_bytes(path)?.as_deref().map(parse).transpose()
}

// A partial restore can leave two valid files in the wrong order. Treat
// the stale primary as damaged so only explicit recovery can replace it.
fn check_primary(
    primary: Result<Option<Snapshot>>,
    backup: &Result<Option<Snapshot>>,
) -> Result<Option<Snapshot>> {
    if matches!((&primary, backup), (Ok(Some(main)), Ok(Some(copy))) if main.revision < copy.revision)
    {
        return Err(INVALID);
    }
    primary
}

fn load(dir: &Path) -> Result<Option<Snapshot>> {
    let backup = read_file(&dir.join(BACKUP));
    let primary = check_primary(read_file(&dir.join(PRIMARY)), &backup);
    match primary {
        Ok(None) | Err(INVALID) => match backup? {
            Some(mut copy) => {
                copy.recovered = true;
                Ok(Some(copy))
            }
            None => primary,
        },
        _ => primary,
    }
}

// Unknown, damaged or migrating preferences must take the regular startup path.
pub(crate) fn can_defer_window(dir: &Path) -> bool {
    let Ok(Some(snapshot)) = load(dir) else {
        return false;
    };
    !snapshot.recovered
        && snapshot.values.get("watchSlots").is_none_or(|value| {
            serde_json::from_str::<Vec<String>>(value).is_ok_and(|slots| slots.is_empty())
        })
}

fn replace(path: &Path, snapshot: &Snapshot, overwrite: bool) -> Result<()> {
    let data = serde_json::to_vec(snapshot).map_err(|_| INVALID)?;
    if data.len() > MAX_SIZE {
        return Err(INVALID);
    }
    write_atomic(path, &data, overwrite)
}

pub(crate) fn write_atomic(path: &Path, data: &[u8], overwrite: bool) -> Result<()> {
    let temp = path.with_extension(format!("{}.tmp", uuid::Uuid::new_v4()));
    let mut file = OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(&temp)
        .map_err(|_| IO_ERROR)?;
    let result = file.write_all(data).and_then(|_| file.sync_all());
    drop(file);
    if result.is_err() || move_file(&temp, path, overwrite).is_err() {
        let _ = fs::remove_file(temp);
        return Err(IO_ERROR);
    }
    Ok(())
}

fn move_file(source: &Path, path: &Path, overwrite: bool) -> Result<()> {
    let flags = MOVEFILE_WRITE_THROUGH
        | if overwrite {
            MOVEFILE_REPLACE_EXISTING
        } else {
            0
        };
    // Both names are null-terminated and in the same directory on the same volume.
    if unsafe {
        MoveFileExW(
            platform::wide(source).as_ptr(),
            platform::wide(path).as_ptr(),
            flags,
        )
    } == 0
    {
        return Err(IO_ERROR);
    }
    Ok(())
}

fn next(previous: Option<&Snapshot>, expected: u64, values: Values) -> Result<Snapshot> {
    if previous.map_or(0, |item| item.revision) != expected || expected >= MAX_SAFE {
        return Err("Настройки изменились. Перезапустите лаунчер");
    }
    if !valid(&values) {
        return Err(INVALID);
    }
    Ok(Snapshot {
        schema: SCHEMA,
        revision: expected + 1,
        values,
        recovered: false,
    })
}

fn save(dir: &Path, expected: u64, values: Values) -> Result<u64> {
    save_with(dir, expected, values, replace)
}

fn save_with(
    dir: &Path,
    expected: u64,
    values: Values,
    mut write: impl FnMut(&Path, &Snapshot, bool) -> Result<()>,
) -> Result<u64> {
    let previous = load(dir)?;
    let snapshot = next(previous.as_ref(), expected, values)?;
    match previous {
        Some(ref old) if !old.recovered => {
            let backup = dir.join(BACKUP);
            match read_file(&backup) {
                Ok(Some(copy)) if copy.revision > old.revision => return Err(RECHECK),
                Ok(_) | Err(INVALID) => write(&backup, old, true)?,
                Err(reason) => return Err(reason),
            }
        }
        None => {
            // Only the primary commits revision one. A failed auxiliary copy
            // is recreated from this revision before the next change.
            write(&dir.join(PRIMARY), &snapshot, false)?;
            let _ = write(&dir.join(BACKUP), &snapshot, false);
            return Ok(snapshot.revision);
        }
        Some(_) => return Err(RECHECK),
    }
    write(&dir.join(PRIMARY), &snapshot, true)?;
    Ok(snapshot.revision)
}

fn authorize(window: &Window) -> Result<()> {
    if window.label() != "main" || !window.state::<State>().accepted.load(Ordering::Acquire) {
        return Err("Сначала примите соглашение");
    }
    Ok(())
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
enum Slot {
    Valid,
    Missing,
    Invalid,
    Future,
    Unreadable,
}

impl Slot {
    fn status<T>(read: &Result<Option<T>>) -> Self {
        match *read {
            Ok(Some(_)) => Self::Valid,
            Ok(None) => Self::Missing,
            Err(INVALID) => Self::Invalid,
            Err(FUTURE) => Self::Future,
            Err(_) => Self::Unreadable,
        }
    }
}

// Only this allowlisted summary may be included in a diagnostics report.
#[derive(Clone, Copy, Debug, Serialize)]
pub(crate) struct Health {
    schema: u32,
    primary: Slot,
    backup: Slot,
}

#[derive(Serialize)]
pub(crate) struct Recovery {
    #[serde(flatten)]
    health: Health,
    token: Option<String>,
}

#[derive(PartialEq)]
struct Originals {
    damaged: Option<Vec<u8>>,
    backup: Snapshot,
}

fn inspect(dir: &Path) -> (Health, Option<Originals>) {
    let bytes = read_bytes(&dir.join(PRIMARY));
    let primary = bytes
        .as_ref()
        .map_err(|e| *e)
        .and_then(|raw| raw.as_deref().map(parse).transpose());
    let backup = read_file(&dir.join(BACKUP));
    let primary = check_primary(primary, &backup);
    let health = Health {
        schema: SCHEMA,
        primary: Slot::status(&primary),
        backup: Slot::status(&backup),
    };
    let restore = match (primary, backup) {
        (Ok(None) | Err(INVALID), Ok(Some(backup))) => Some(Originals {
            damaged: bytes.ok().flatten(),
            backup,
        }),
        _ => None,
    };
    (health, restore)
}

impl Store {
    fn inspect(&self) -> (Health, Option<Originals>) {
        if preview() {
            return (
                Health {
                    schema: SCHEMA,
                    primary: if self.memory.is_some() {
                        Slot::Valid
                    } else {
                        Slot::Missing
                    },
                    backup: Slot::Missing,
                },
                None,
            );
        }
        inspect(&folder())
    }

    fn prepare(&mut self, (health, originals): (Health, Option<Originals>)) -> Recovery {
        self.pending = originals.map(|files| (uuid::Uuid::new_v4().to_string(), files));
        Recovery {
            health,
            token: self.pending.as_ref().map(|(id, _)| id.clone()),
        }
    }

    fn restore(&mut self, dir: &Path, token: &str) -> Result<()> {
        let (_, expected) = self
            .pending
            .take_if(|(id, _)| id.as_str() == token)
            .ok_or(RECHECK)?;
        if inspect(dir).1.as_ref() != Some(&expected) {
            return Err(RECHECK);
        }
        let primary = dir.join(PRIMARY);
        let Some(original) = expected.damaged else {
            return replace(&primary, &expected.backup, false);
        };
        // Never replace a file installed by another process, including at rollback.
        let kept = dir.join(format!("settings.{}.damaged", uuid::Uuid::new_v4()));
        move_file(&primary, &kept, false)?;
        let result = match read_bytes(&kept) {
            Ok(Some(bytes)) if bytes == original => replace(&primary, &expected.backup, false),
            _ => Err(RECHECK),
        };
        if result.is_err() {
            move_file(&kept, &primary, false)?;
        }
        result
    }
}

pub(crate) fn health() -> Health {
    STORE
        .lock()
        .map(|store| store.inspect().0)
        .unwrap_or(Health {
            schema: SCHEMA,
            primary: Slot::Unreadable,
            backup: Slot::Unreadable,
        })
}

#[tauri::command]
pub(crate) async fn settings_recovery(window: Window) -> Result<Recovery> {
    authorize(&window)?;
    tauri::async_runtime::spawn_blocking(|| {
        let mut store = STORE.lock().map_err(|_| IO_ERROR)?;
        let check = store.inspect();
        Ok(store.prepare(check))
    })
    .await
    .map_err(|_| IO_ERROR)?
}

static RESTORING: AtomicBool = AtomicBool::new(false);
pub(crate) fn restoring() -> bool {
    RESTORING.load(Ordering::Acquire)
}
struct RestoreGuard;
impl Drop for RestoreGuard {
    fn drop(&mut self) {
        RESTORING.store(false, Ordering::Release);
    }
}

#[tauri::command]
pub(crate) async fn settings_restore(window: Window, token: String) -> Result<()> {
    authorize(&window)?;
    if preview() || token.len() != 36 || RESTORING.swap(true, Ordering::AcqRel) {
        return Err(RECHECK);
    }
    let guard = RestoreGuard;
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = guard;
        STORE
            .lock()
            .map_err(|_| IO_ERROR)?
            .restore(&folder(), &token)
    })
    .await
    .map_err(|_| IO_ERROR)?
}

#[tauri::command]
pub(crate) async fn settings_read(window: Window) -> Result<Option<Snapshot>> {
    authorize(&window)?;
    tauri::async_runtime::spawn_blocking(|| {
        let store = STORE.lock().map_err(|_| IO_ERROR)?;
        if preview() || crate::safe_mode() {
            Ok(store.memory.clone())
        } else {
            load(&folder())
        }
    })
    .await
    .map_err(|_| IO_ERROR)?
}

#[tauri::command]
pub(crate) async fn settings_save(
    window: Window,
    expected_revision: u64,
    values: Values,
) -> Result<u64> {
    authorize(&window)?;
    SAVES.begin();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let mut store = STORE.lock().map_err(|_| IO_ERROR)?;
        if preview() || crate::safe_mode() {
            let snapshot = next(store.memory.as_ref(), expected_revision, values)?;
            store.memory = Some(snapshot);
            Ok(expected_revision + 1)
        } else {
            save(&folder(), expected_revision, values)
        }
    })
    .await
    .unwrap_or(Err(IO_ERROR));
    SAVES.finish(result.is_ok());
    result
}

#[cfg(test)]
mod tests {
    #[test]
    fn restore_guard_blocks_normal_exit_only_until_completion() {
        assert!(!RESTORING.swap(true, Ordering::AcqRel));
        let guard = RestoreGuard;
        assert!(restoring());
        drop(guard);
        assert!(!restoring());
    }

    #[test]
    fn native_exit_waits_for_a_successful_save_or_confirmation() {
        let status = super::SaveStatus::default();
        assert!(!status.needs_confirmation());
        status.begin();
        assert!(status.needs_confirmation());
        status.finish(false);
        assert!(status.needs_confirmation());
        status.begin();
        status.finish(true);
        assert!(!status.needs_confirmation());
    }

    use super::*;

    fn fixture(check: impl FnOnce(&Path)) {
        let dir = std::env::temp_dir().join(format!("launcher-settings-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&dir).unwrap();
        check(&dir);
        fs::remove_dir_all(dir).unwrap();
    }
    fn prefs(skin: &str) -> Values {
        Values::from([
            ("skin".into(), skin.into()),
            ("gameFor.server26".into(), "Legacy".into()),
        ])
    }

    #[test]
    fn tray_waits_for_open_only_with_known_settings_and_no_slot_alerts() {
        fixture(|dir| {
            assert!(!can_defer_window(dir));
            let mut values = prefs("original");
            save(dir, 0, values.clone()).unwrap();
            assert!(can_defer_window(dir));
            values.insert("watchSlots".into(), "[\"server26\"]".into());
            save(dir, 1, values.clone()).unwrap();
            assert!(!can_defer_window(dir));
            values.insert("watchSlots".into(), "[]".into());
            save(dir, 2, values).unwrap();
            assert!(can_defer_window(dir));
            fs::write(dir.join(PRIMARY), b"{").unwrap();
            assert!(!can_defer_window(dir));
        });
    }

    #[test]
    fn migrate_commit_and_recover() {
        fixture(|dir| {
            assert!(load(dir).unwrap().is_none());
            assert_eq!(save(dir, 0, prefs("oled")), Ok(1));
            assert_eq!(save(dir, 1, prefs("white")), Ok(2));
            assert!(save(dir, 1, prefs("original")).is_err());
            assert_eq!(load(dir).unwrap().unwrap().values, prefs("white"));
            fs::write(dir.join(PRIMARY), b"{").unwrap();
            let restored = load(dir).unwrap().unwrap();
            assert!(restored.recovered);
            assert_eq!(restored.values, prefs("oled"));
            assert_eq!(save(dir, 1, prefs("original")), Err(RECHECK));
            let mut store = Store::default();
            let recovery = store.prepare(inspect(dir));
            assert_eq!(
                serde_json::to_value(recovery.health).unwrap(),
                serde_json::json!({"schema": 1, "primary":"invalid", "backup":"valid"})
            );
            assert_eq!(fs::read(dir.join(PRIMARY)).unwrap(), b"{");
            let token = recovery.token.unwrap();
            store.restore(dir, &token).unwrap();
            assert_eq!(store.restore(dir, &token), Err(RECHECK));
            let original = fs::read_dir(dir)
                .unwrap()
                .map(|entry| entry.unwrap().path())
                .find(|p| p.extension().is_some_and(|e| e == "damaged"))
                .unwrap();
            assert_eq!(fs::read(original).unwrap(), b"{");
            assert_eq!(load(dir).unwrap().unwrap().values, prefs("oled"));
            assert_eq!(save(dir, 1, prefs("original")), Ok(2));
            assert_eq!(
                read_file(&dir.join(BACKUP)).unwrap().unwrap().values,
                prefs("oled")
            );
            assert!(!load(dir).unwrap().unwrap().recovered);
        });
    }

    #[test]
    fn newer_backup_survives_a_stale_primary_until_explicit_restore() {
        fixture(|dir| {
            let primary = dir.join(PRIMARY);
            let backup = dir.join(BACKUP);
            save(dir, 0, prefs("oled")).unwrap();
            let stale = fs::read(&primary).unwrap();
            save(dir, 1, prefs("white")).unwrap();
            save(dir, 2, prefs("original")).unwrap();
            let newer = fs::read(&backup).unwrap();
            fs::write(&primary, &stale).unwrap();

            assert!(save(dir, 1, prefs("original")).is_err());
            assert_eq!(fs::read(&backup).unwrap(), newer);
            assert_eq!(fs::read(&primary).unwrap(), stale);
            assert!(!can_defer_window(dir));
            let snapshot = load(dir).unwrap().unwrap();
            assert!(snapshot.recovered);
            assert_eq!(snapshot.values, prefs("white"));
            assert_eq!(save(dir, 2, prefs("original")), Err(RECHECK));

            let mut store = Store::default();
            let check = store.prepare(inspect(dir));
            assert_eq!(check.health.primary, Slot::Invalid);
            assert_eq!(check.health.backup, Slot::Valid);
            store.restore(dir, &check.token.unwrap()).unwrap();
            assert_eq!(fs::read(&primary).unwrap(), newer);
            assert_eq!(save(dir, 2, prefs("original")), Ok(3));
            assert_eq!(fs::read(&backup).unwrap(), newer);
        });
    }

    #[test]
    fn recovery_requires_the_last_preview_and_rechecks_both_files() {
        fixture(|dir| {
            save(dir, 0, prefs("white")).unwrap();
            let backup = dir.join(BACKUP);
            let primary = dir.join(PRIMARY);
            let valid = fs::read(&backup).unwrap();
            let mut store = Store::default();
            assert!(store.prepare(inspect(dir)).token.is_none());
            fs::write(&primary, b"damaged").unwrap();
            let stale = store.prepare(inspect(dir)).token.unwrap();
            let newer = store.prepare(inspect(dir)).token.unwrap();
            assert_ne!(newer, stale);
            assert_eq!(store.restore(dir, &stale), Err(RECHECK));
            for path in [&primary, &backup] {
                let token = store.prepare(inspect(dir)).token.unwrap();
                let original = fs::read(path).unwrap();
                let future = br#"{"schema":2,"other":"PRIVATE"}"#;
                fs::write(path, future).unwrap();
                assert_eq!(store.restore(dir, &token), Err(RECHECK));
                let preview = store.prepare(inspect(dir));
                assert!(preview.token.is_none());
                assert!(!serde_json::to_string(&preview).unwrap().contains("PRIVATE"));
                assert_eq!(fs::read(path).unwrap(), future);
                fs::write(path, original).unwrap();
            }
            fs::write(&backup, b"broken").unwrap();
            let broken = store.prepare(inspect(dir));
            assert_eq!(broken.health.backup, Slot::Invalid);
            assert!(broken.token.is_none());
            assert_eq!(fs::read(&primary).unwrap(), b"damaged");
            fs::write(&backup, &valid).unwrap();
            fs::remove_file(&primary).unwrap();
            let missing = store.prepare(inspect(dir));
            assert_eq!(missing.health.primary, Slot::Missing);
            store.restore(dir, &missing.token.unwrap()).unwrap();
            assert_eq!(fs::read(&primary).unwrap(), valid);
            assert_eq!(fs::read_dir(dir).unwrap().count(), 2);
        });
    }

    #[test]
    fn failed_recovery_leaves_both_files_untouched() {
        use std::os::windows::fs::OpenOptionsExt;
        fixture(|dir| {
            save(dir, 0, prefs("white")).unwrap();
            let primary = dir.join(PRIMARY);
            let backup = fs::read(dir.join(BACKUP)).unwrap();
            fs::write(&primary, b"damaged").unwrap();
            let mut store = Store::default();
            let token = store.prepare(inspect(dir)).token.unwrap();
            let lock = OpenOptions::new()
                .read(true)
                .share_mode(1)
                .open(&primary)
                .unwrap();
            assert_eq!(store.restore(dir, &token), Err(IO_ERROR));
            drop(lock);
            assert_eq!(fs::read(primary).unwrap(), b"damaged");
            assert_eq!(fs::read(dir.join(BACKUP)).unwrap(), backup);
            assert_eq!(fs::read_dir(dir).unwrap().count(), 2);
        });
    }

    #[test]
    fn refuse_unknown_schema_and_bad_inputs() {
        fixture(|dir| {
            save(dir, 0, prefs("oled")).unwrap();
            fs::write(dir.join(PRIMARY), br#"{"schema":2,"newKey":true}"#).unwrap();
            assert_eq!(save(dir, 1, prefs("white")), Err(FUTURE));
            assert_eq!(load(dir).unwrap_err(), FUTURE);
            fs::write(dir.join(PRIMARY), b"{").unwrap();
            fs::write(dir.join(BACKUP), b"bad").unwrap();
            assert_eq!(save(dir, 0, Values::new()), Err(INVALID));
        });
        for (k, v) in [
            ("directNoticeV1", "updater"),
            ("token", "value"),
            ("scale", "140"),
            ("favorites", r#"["server1","server1"]"#),
            ("server", "server"),
            ("gameFor.server0x", "Legacy"),
            ("watchSlots", r#"["server1234567"]"#),
            ("slotThresholds", r#"[{"id":"server1","count":0}]"#),
        ] {
            assert!(!allowed(k, v));
        }
        assert!(allowed(
            "slotThresholds",
            r#"[{"id":"server26","count":1}]"#
        ));
    }

    #[test]
    fn protect_unrecognized_settings_in_either_slot() {
        fixture(|dir| {
            save(dir, 0, prefs("oled")).unwrap();
            let original = fs::read(dir.join(PRIMARY)).unwrap();
            let mut large = br#"{"schema":2,"values":{}}"#.to_vec();
            large.resize(MAX_SIZE + 1, b' ');
            fs::write(dir.join(PRIMARY), &large).unwrap();
            assert_eq!(load(dir).unwrap_err(), TOO_LARGE);
            assert_eq!(save(dir, 1, prefs("white")), Err(TOO_LARGE));
            assert_eq!(fs::read(dir.join(PRIMARY)).unwrap(), large);

            fs::write(dir.join(PRIMARY), &original).unwrap();
            let future = br#"{"schema":2}"#;
            fs::write(dir.join(BACKUP), future).unwrap();
            assert_eq!(save(dir, 1, prefs("white")), Err(FUTURE));
            assert_eq!(fs::read(dir.join(PRIMARY)).unwrap(), original);
            assert_eq!(fs::read(dir.join(BACKUP)).unwrap(), future.as_slice());

            fs::write(dir.join(BACKUP), b"{").unwrap();
            assert_eq!(save(dir, 1, prefs("white")), Ok(2));
            assert_eq!(fs::read(dir.join(BACKUP)).unwrap(), original);
        });
    }

    #[test]
    fn first_save_failure_can_retry_from_zero() {
        fixture(|dir| {
            let primary = dir.join(PRIMARY);
            let first = save_with(dir, 0, prefs("original"), |path, value, overwrite| {
                if path == primary {
                    return Err(IO_ERROR);
                }
                replace(path, value, overwrite)
            });
            assert_eq!(first, Err(IO_ERROR));
            assert!(load(dir).unwrap().is_none());
            assert_eq!(save(dir, 0, prefs("oled")), Ok(1));
            assert_eq!(load(dir).unwrap().unwrap().values, prefs("oled"));
            assert!(save(dir, 0, prefs("white")).is_err());
        });
    }

    #[test]
    fn first_backup_failure_preserves_the_committed_revision() {
        fixture(|dir| {
            let backup = dir.join(BACKUP);
            let first = save_with(dir, 0, prefs("white"), |path, value, overwrite| {
                if path == backup {
                    return Err(IO_ERROR);
                }
                replace(path, value, overwrite)
            });
            assert_eq!(first, Ok(1));
            assert!(!backup.exists());
            assert_eq!(save(dir, 1, prefs("oled")), Ok(2));
            assert_eq!(read_file(&backup).unwrap().unwrap().values, prefs("white"));
        });
    }

    #[test]
    fn locked_destination_preserves_primary() {
        use std::os::windows::fs::OpenOptionsExt;
        fixture(|dir| {
            save(dir, 0, prefs("white")).unwrap();
            let lock = OpenOptions::new()
                .read(true)
                .share_mode(1)
                .open(dir.join(PRIMARY))
                .unwrap();
            assert!(save(dir, 1, prefs("oled")).is_err());
            drop(lock);
            assert_eq!(load(dir).unwrap().unwrap().values, prefs("white"));
            assert_eq!(fs::read_dir(dir).unwrap().count(), 2);
        });
    }
}
