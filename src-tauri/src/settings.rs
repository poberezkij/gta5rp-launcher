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
type Values = BTreeMap<String, String>;
type Result<T> = std::result::Result<T, &'static str>;

// The lock also serializes read/compare/replace across outstanding IPC calls.
// Previews use process-local state and never touch the user's files.
static STORE: Mutex<Option<Snapshot>> = Mutex::new(None);

#[derive(Clone, Debug, Serialize, Deserialize)]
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

fn read_file(path: &Path) -> Result<Option<Snapshot>> {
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
    let raw: serde_json::Value = serde_json::from_slice(&bytes).map_err(|_| INVALID)?;
    if raw["schema"].as_u64().is_some_and(|v| v > SCHEMA as u64) {
        return Err(FUTURE);
    }
    let snapshot: Snapshot = serde_json::from_value(raw).map_err(|_| INVALID)?;
    if snapshot.schema != SCHEMA
        || !(1..=MAX_SAFE).contains(&snapshot.revision)
        || !valid(&snapshot.values)
    {
        return Err(INVALID);
    }
    Ok(Some(snapshot))
}

fn load(dir: &Path) -> Result<Option<Snapshot>> {
    let primary = read_file(&dir.join(PRIMARY));
    match primary {
        Ok(None) | Err(INVALID) => match read_file(&dir.join(BACKUP))? {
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
    let Ok(Some(snapshot)) = read_file(&dir.join(PRIMARY)) else {
        return false;
    };
    snapshot.values.get("watchSlots").is_none_or(|value| {
        serde_json::from_str::<Vec<String>>(value).is_ok_and(|slots| slots.is_empty())
    })
}

fn replace(path: &Path, snapshot: &Snapshot, overwrite: bool) -> Result<()> {
    let data = serde_json::to_vec(snapshot).map_err(|_| INVALID)?;
    if data.len() > MAX_SIZE {
        return Err(INVALID);
    }
    let temp = path.with_extension(format!("{}.tmp", uuid::Uuid::new_v4()));
    let mut file = OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(&temp)
        .map_err(|_| IO_ERROR)?;
    let result = file.write_all(&data).and_then(|_| file.sync_all());
    drop(file);
    let flags = MOVEFILE_WRITE_THROUGH
        | if overwrite {
            MOVEFILE_REPLACE_EXISTING
        } else {
            0
        };
    // Both names are null-terminated and in the same directory on the same volume.
    if result.is_err()
        || unsafe {
            MoveFileExW(
                platform::wide(&temp).as_ptr(),
                platform::wide(path).as_ptr(),
                flags,
            )
        } == 0
    {
        let _ = fs::remove_file(temp);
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
        _ => {} // Preserve the last known good copy during recovery.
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

#[tauri::command]
pub(crate) async fn settings_read(window: Window) -> Result<Option<Snapshot>> {
    authorize(&window)?;
    tauri::async_runtime::spawn_blocking(|| {
        let memory = STORE.lock().map_err(|_| IO_ERROR)?;
        if preview() {
            Ok(memory.clone())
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
        let mut memory = STORE.lock().map_err(|_| IO_ERROR)?;
        if preview() {
            let snapshot = next(memory.as_ref(), expected_revision, values)?;
            *memory = Some(snapshot);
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
            assert_eq!(save(dir, 1, prefs("original")), Ok(2));
            assert_eq!(
                read_file(&dir.join(BACKUP)).unwrap().unwrap().values,
                prefs("oled")
            );
            assert!(!load(dir).unwrap().unwrap().recovered);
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
