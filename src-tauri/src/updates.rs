const PUBLIC:&str="MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEUSQ/eaRXSPj2FAGkD0fksNW59DcMIrt2oJLuIRwbaDUwh83LatMATcOs72XjwuYfDk5LHGjgnzALg/URvfdA9Q==";
use crate::{cache, client, executable, platform, preview, send, State, Window, VERSION};
use anyhow::{ensure, Context, Result};
use base64::{engine::general_purpose::STANDARD, Engine};
use p256::{
    ecdsa::{signature::Verifier, Signature, VerifyingKey},
    pkcs8::DecodePublicKey,
};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::io::Seek;
use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
use std::{fs, path::Path, sync::atomic::Ordering};
use tauri::Manager;
use uuid::Uuid;
use windows_sys::Win32::{Foundation::*, System::Threading::*};

mod backup;
mod feed;
mod replace;
mod space;
use replace::replace_and_confirm;
mod transfer;
pub(super) use transfer::Download;

const REPO: &str = "poberezkij/gta5rp-launcher";
const FILE: &str = "GTA5RP-Launcher.exe";
type Version = [u32; 3];
fn version(s: &str) -> Option<Version> {
    let v: Version = s
        .strip_prefix('v')?
        .split('.')
        .map(str::parse)
        .collect::<Result<Vec<_>, _>>()
        .ok()?
        .try_into()
        .ok()?;
    (format!("v{}.{}.{}", v[0], v[1], v[2]) == s).then_some(v)
}
fn installed() -> Version {
    version(&format!("v{VERSION}")).unwrap()
}
#[derive(Clone, Debug)]
pub struct Package {
    v: Version,
    url: String,
    mirror: Option<String>,
    size: u64,
    hash: String,
}
fn verify_signature(message: &[u8], encoded: &str) -> Option<()> {
    let sig = Signature::from_slice(&STANDARD.decode(encoded).ok()?).ok()?;
    let key = VerifyingKey::from_public_key_der(&STANDARD.decode(PUBLIC).ok()?).ok()?;
    key.verify(message, &sig).ok()
}
fn verify(release: &Value, current: Version) -> Option<Package> {
    let tag = release["tag_name"].as_str()?;
    let v = version(tag)?;
    if v <= current || release["draft"] != false || release["prerelease"] != false {
        return None;
    }
    let url = format!("https://github.com/{REPO}/releases/download/{tag}/{FILE}");
    let file = release["assets"]
        .as_array()?
        .iter()
        .find(|f| f["browser_download_url"] == url)?;
    let size = file["size"].as_u64()?;
    let hash = file["digest"].as_str()?.strip_prefix("sha256:")?;
    if !(1..=200_000_000).contains(&size)
        || hash.len() != 64
        || !hash.bytes().all(|c| c.is_ascii_hexdigit())
    {
        return None;
    }
    let encoded = release["body"]
        .as_str()?
        .split_once("<!-- launcher-signature:")?
        .1
        .split_once(" -->")?
        .0;
    verify_signature(
        format!("{REPO}|{tag}|{FILE}|sha256:{hash}").as_bytes(),
        encoded,
    )?;
    Some(Package {
        v,
        url,
        mirror: None,
        size,
        hash: hash.into(),
    })
}
pub fn history(w: &Window, manual: bool) -> Result<()> {
    let state = w.state::<State>();
    let _guard = state.release_lock.lock().unwrap();
    let current = installed();
    let floor = state
        .package
        .lock()
        .unwrap()
        .as_ref()
        .map_or(current, |pkg| pkg.v);
    let feed = feed::history(floor, manual)?;
    let data = &feed.rows;
    if let Some(proof) = backup::receipt(data, current) {
        *state.rollback_receipt.lock().unwrap() = Some(proof);
    }
    let package = data
        .iter()
        .filter_map(|r| feed.package(r, current))
        .max_by_key(|p| p.v);
    let available = package
        .as_ref()
        .map(|p| format!("{}.{}.{}", p.v[0], p.v[1], p.v[2]));
    let mut items: Vec<_> = data
        .iter()
        .filter(|r| r["draft"] == false && r["prerelease"] == false)
        .map(|r| {
            let body = r["body"]
                .as_str()
                .unwrap_or("")
                .split("<!--")
                .next()
                .unwrap()
                .split("SHA-256")
                .next()
                .unwrap()
                .trim();
            json!({"tag":r["tag_name"],"date":r["published_at"],"body":body})
        })
        .collect();
    let tag = format!("v{VERSION}");
    if !items.iter().any(|i| i["tag"] == tag) {
        let date = executable()?.metadata()?.modified()?;
        items.insert(0,json!({"tag":tag,"date":time::OffsetDateTime::from(date).format(&time::format_description::well_known::Rfc3339)?,"body":include_str!("../../release-notes.md")}));
    }
    let unsigned = package.is_none()
        && items.iter().any(|r| {
            r["tag"]
                .as_str()
                .and_then(version)
                .is_some_and(|v| v > current)
        });
    let size = package.as_ref().map(|p| p.size);
    *state.package.lock().unwrap() = package;
    send(
        w,
        json!({"history":items,"releaseSource":feed.source(),"available":available,"updateSize":size,"unsigned":unsigned}),
    );
    Ok(())
}
pub fn report_failure(w: &Window) {
    send(w, json!({"releaseError":true,"retryAt":feed::retry_at()}))
}
pub fn monitor(w: Window) {
    let s = w.state::<State>();
    loop {
        std::thread::sleep(feed::interval());
        if s.watch.load(Ordering::Acquire)
            && !s.installing.load(Ordering::Acquire)
            && history(&w, false).is_err()
        {
            report_failure(&w);
        }
    }
}
pub fn restarting() -> bool {
    restart_event(false)
}
pub fn signal() {
    restart_event(true);
}
fn restart_event(signal: bool) -> bool {
    for arg in std::env::args() {
        if let Some(id) = arg
            .strip_prefix("--restart=")
            .and_then(|s| Uuid::parse_str(s).ok())
        {
            let name = platform::wide(format!("GTA5RP-{}", id.simple()));
            unsafe {
                let h = OpenEventW(EVENT_MODIFY_STATE, 0, name.as_ptr());
                if !h.is_null() {
                    if signal {
                        SetEvent(h);
                    }
                    CloseHandle(h);
                    return true;
                }
            }
        }
    }
    false
}
fn digest(file: &mut fs::File) -> Result<String> {
    file.rewind()?;
    let mut hasher = Sha256::new();
    std::io::copy(file, &mut hasher)?;
    Ok(format!("{:x}", hasher.finalize()))
}

pub(crate) struct HeldPackage {
    path: std::path::PathBuf,
    hash: String,
}

impl Drop for HeldPackage {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.path);
    }
}

fn download_file(w: &Window, p: &Package, target: &Path, temp: &Path) -> Result<()> {
    ensure!(
        target
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("exe"))
            && target.metadata()?.file_attributes() & 0x400 == 0,
        "Нужен локальный EXE"
    );
    space::check(target, p.size, p.size)?;
    let mut file = fs::OpenOptions::new()
        .create_new(true)
        .read(true)
        .write(true)
        .share_mode(0)
        .open(temp)
        .context("Не удалось записать обновление в папку лаунчера")?;
    let state = w.state::<State>();
    let token = state.download.begin();
    send(
        w,
        json!({"progress":0,"phase":"download","total":p.size,"bytes":0,"downloadId":token.to_string()}),
    );
    let result = transfer::download(w, p, target, &mut file, &state.download);
    if state.download.finish() {
        return Err(Cancelled.into());
    }
    result?;
    send(w, json!({"progress":100,"phase":"verify"}));
    file.sync_all()?;
    ensure!(
        file.metadata()?.len() == p.size && digest(&mut file)? == p.hash,
        "Не совпадает SHA-256"
    );
    Ok(())
}

fn activate(w: &Window, p: &Package, target: &Path, temp: &Path) -> Result<()> {
    let id = Uuid::new_v4().simple().to_string();
    let handle = platform::Handle(unsafe {
        CreateEventW(
            std::ptr::null(),
            1,
            0,
            platform::wide(format!("GTA5RP-{id}")).as_ptr(),
        )
    });
    ensure!(!handle.0.is_null(), "Не удалось подготовить перезапуск");
    let backup = target.with_extension(format!("exe.{VERSION}.{id}.bak"));
    send(w, json!({"progress":100,"phase":"install"}));
    replace_and_confirm(target, temp, &backup, || {
        let mut lock = fs::OpenOptions::new()
            .read(true)
            .share_mode(1)
            .open(target)?;
        ensure!(
            digest(&mut lock)? == p.hash,
            "Ошибка проверки установленного файла"
        );
        send(w, json!({"progress":100,"phase":"restart"}));
        let mut child = std::process::Command::new(target)
            .current_dir(target.parent().unwrap())
            .arg(format!("--restart={id}"))
            .spawn()?;
        for _ in 0..90 {
            if unsafe { WaitForSingleObject(handle.0, 500) } == WAIT_OBJECT_0 {
                return Ok(());
            }
            if child.try_wait()?.is_some() {
                break;
            }
        }
        // Only the child spawned here can be stopped on failed startup.
        if child.try_wait()?.is_none() {
            child.kill()?;
            child.wait()?;
        }
        anyhow::bail!("Новая версия не ответила.")
    })?;
    // The parent still runs from this file. Rotate it only after the new UI responds.
    // If Windows refuses a move, keep the original backup available for recovery.
    let dir = backup::dir();
    if archive_previous(&backup, &dir).is_ok() {
        let receipt = w.state::<State>().rollback_receipt.lock().unwrap().clone();
        let _ = backup::store(&dir, receipt.as_ref());
    }
    Ok(())
}
fn archive_previous(backup: &Path, dir: &Path) -> std::io::Result<()> {
    fs::create_dir_all(dir)?;
    fs::rename(backup, dir.join("previous.exe.bak"))
}
// Temporary file locks are common just after process exit. Wait only on the
// installer worker, and only for transient Windows access/sharing errors.
fn retry_move(mut action: impl FnMut() -> std::io::Result<()>) -> std::io::Result<()> {
    for delay in [40, 80, 160, 320] {
        match action() {
            Err(e) if matches!(e.raw_os_error(), Some(5 | 32 | 33)) => {
                std::thread::sleep(std::time::Duration::from_millis(delay))
            }
            result => return result,
        }
    }
    action()
}
fn published(tag: &str) -> Result<Package> {
    let feed = feed::load(Some(tag), installed()).context("Не удалось получить выпуск")?;
    let row = feed
        .rows
        .iter()
        .find(|r| r["tag_name"] == tag)
        .context("Версия не совпадает")?;
    feed.package(row, [0; 3])
        .context("Подпись релиза не подтверждена")
}
fn previous(packages: impl Iterator<Item = Package>, current: Version) -> Option<Package> {
    packages.filter(|p| p.v < current).max_by_key(|p| p.v)
}

fn rollback_package(w: &Window) -> Result<Package> {
    ensure!(
        w.state::<State>().recovery && !preview(),
        "Доступно только при безопасном запуске"
    );
    let feed = feed::load(None, installed()).context("Не удалось проверить предыдущие выпуски")?;
    previous(
        feed.rows.iter().filter_map(|row| feed.package(row, [0; 3])),
        installed(),
    )
    .context("Предыдущий подписанный выпуск не найден")
}

fn checked_backup(w: &Window) -> Result<Package> {
    ensure!(
        w.state::<State>().recovery && !preview(),
        "Доступно только при безопасном запуске"
    );
    backup::lookup(&backup::dir(), installed()).context("Нет проверенной локальной копии.")
}

pub fn previous_patch(w: &Window) -> Result<(String, bool)> {
    let (pkg,local) = match checked_backup(w) {
        Ok(pkg) => (pkg,true),
        Err(_) => (rollback_package(w).context("Нет проверенной копии на этом ПК. Для загрузки предыдущего выпуска подключитесь к интернету.")?,false),
    };
    let [a, b, c] = pkg.v;
    Ok((format!("{a}.{b}.{c}"), local))
}

pub fn recover(w: &Window, expected: &str) -> Result<()> {
    let state = w.state::<State>();
    let _guard = state.release_lock.lock().unwrap();
    let (expected, pkg, mode) = if let Some(tag) = expected.strip_prefix("local:") {
        (tag, checked_backup(w)?, Install::Offline)
    } else {
        (expected, rollback_package(w)?, Install::Now)
    };
    ensure!(
        version(&format!("v{expected}")) == Some(pkg.v),
        "Предыдущий выпуск изменился. Повторите проверку."
    );
    apply(w, &state, &pkg, mode)
}

fn matches_package(path: &Path, p: &Package) -> Result<bool> {
    let mut file = fs::File::open(path).context("Не удалось прочитать файл лаунчера")?;
    Ok(file.metadata()?.len() == p.size && digest(&mut file)? == p.hash)
}

// Repair is explicitly requested and restricted to the currently installed version.
pub fn repair(w: &Window) -> Result<()> {
    ensure!(!preview(), "Предпросмотр");
    let state = w.state::<State>();
    let _guard = state.release_lock.lock().unwrap();
    let pkg = published(&format!("v{VERSION}"))?;
    if matches_package(&executable()?, &pkg)? {
        send(w, json!({"integrity":null}));
        return Ok(());
    }
    apply(w, &state, &pkg, Install::Now)
}

#[derive(Debug)]
struct Cancelled;
impl std::fmt::Display for Cancelled {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Загрузка отменена")
    }
}
impl std::error::Error for Cancelled {}

pub fn install(w: &Window, expected: &str, deferred: bool) -> Result<()> {
    ensure!(!preview());
    let s = w.state::<State>();
    let _guard = s.release_lock.lock().unwrap();
    let pkg = s
        .package
        .lock()
        .unwrap()
        .clone()
        .context("Проверьте обновления")?;
    ensure!(
        version(&format!("v{expected}")) == Some(pkg.v),
        "Версия изменилась"
    );
    if deferred {
        let checked = published(&format!("v{expected}"))?;
        ensure!(
            checked.hash == pkg.hash && checked.size == pkg.size,
            "Выпуск изменился. Проверьте обновления."
        );
        if crate::game::busy(&s)? {
            send(w, json!({"installDeferred":expected}));
            return Ok(());
        }
    }
    apply(
        w,
        &s,
        &pkg,
        if deferred {
            Install::Deferred
        } else {
            Install::Now
        },
    )
}

// The launcher may start another game while the download is running. Serialize
// only the final decision and swap with launch commands, never the download.
fn commit_when_ready(
    state: &State,
    deferred: bool,
    busy: impl FnOnce() -> Result<bool>,
    package: HeldPackage,
    activate: impl FnOnce(&Path) -> Result<()>,
) -> Result<bool> {
    let gate = state.launch_gate.try_lock();
    if deferred && (gate.is_err() || busy()?) {
        *state.held_update.lock().unwrap() = Some(package);
        return Ok(false);
    }
    let _gate = gate.map_err(|_| anyhow::anyhow!("Дождитесь завершения запуска игры."))?;
    activate(&package.path)?;
    Ok(true)
}

fn reusable(held: &HeldPackage, pkg: &Package) -> bool {
    held.hash == pkg.hash
        && held
            .path
            .symlink_metadata()
            .is_ok_and(|m| m.is_file() && m.file_attributes() & 0x400 == 0)
        && matches_package(&held.path, pkg).unwrap_or(false)
}

enum Install {
    Now,
    Deferred,
    Offline,
}

fn apply(w: &Window, s: &State, pkg: &Package, mode: Install) -> Result<()> {
    let target = executable()?;
    s.installing.store(true, Ordering::Release);
    let result = (|| {
        let saved = s.held_update.lock().unwrap().take();
        let package = if matches!(mode, Install::Offline) {
            ensure!(
                target
                    .extension()
                    .is_some_and(|s| s.eq_ignore_ascii_case("exe"))
                    && target.symlink_metadata()?.file_attributes() & 0x400 == 0,
                "Нужен локальный EXE"
            );
            space::check(&target, pkg.size, pkg.size)?;
            send(w, json!({"progress":0,"phase":"verify"}));
            let fresh = HeldPackage {
                path: target.with_extension(format!("exe.{}.download", Uuid::new_v4())),
                hash: pkg.hash.clone(),
            };
            backup::stage(&backup::dir(), pkg, &fresh.path)?;
            fresh
        } else if let Some(held) = saved.filter(|h| reusable(h, pkg)) {
            held
        } else {
            transfer::cleanup_downloads(&target);
            let fresh = HeldPackage {
                path: target.with_extension(format!("exe.{}.download", Uuid::new_v4())),
                hash: pkg.hash.clone(),
            };
            if let Err(e) = download_file(w, pkg, &target, &fresh.path) {
                if e.is::<transfer::Interrupted>() {
                    transfer::save_prefix(&fresh.path, &target, pkg);
                }
                return Err(e);
            }
            fresh
        };
        // Available space can change during transfer or while waiting for GTA.
        space::check(&target, 0, pkg.size)?;
        commit_when_ready(
            s,
            matches!(mode, Install::Deferred),
            || crate::game::busy(s),
            package,
            |file| activate(w, pkg, &target, file),
        )
    })();
    s.installing.store(false, Ordering::Release);
    match result {
        Ok(true) => w.app_handle().exit(0),
        Ok(false) => {
            let [a, b, c] = pkg.v;
            send(
                w,
                json!({"installDeferred":format!("{a}.{b}.{c}"),"packageReady":true}),
            );
        }
        Err(e) if e.is::<Cancelled>() => send(w, json!({"downloadCancelled":true})),
        Err(e) => return Err(e),
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn deferred_install_waits_for_a_second_game_and_reuses_only_verified_bytes() -> Result<()> {
        let state = State::default();
        let path = std::env::temp_dir().join(Uuid::new_v4().to_string());
        fs::write(&path, b"verified")?;
        let pkg = Package {
            v: [0, 8, 69],
            size: 8,
            url: String::new(),
            mirror: None,
            hash: digest(&mut fs::File::open(&path)?)?,
        };
        let staged = || HeldPackage {
            path: path.clone(),
            hash: pkg.hash.clone(),
        };
        let take = || state.held_update.lock().unwrap().take().unwrap();
        assert!(!commit_when_ready(
            &state,
            true,
            || Ok(true),
            staged(),
            |_| panic!("game busy")
        )?);
        let held = take();
        assert!(reusable(&held, &pkg));
        let gate = state.launch_gate.lock().unwrap();
        assert!(!commit_when_ready(
            &state,
            true,
            || Ok(false),
            held,
            |_| panic!("launch in progress")
        )?);
        drop(gate);
        assert!(commit_when_ready(
            &state,
            true,
            || Ok(false),
            take(),
            |file| {
                assert_eq!(fs::read(file)?, b"verified");
                Ok(())
            }
        )?);
        assert!(!path.exists());
        fs::write(&path, b"modified")?;
        assert!(!commit_when_ready(
            &state,
            true,
            || Ok(true),
            staged(),
            |_| panic!()
        )?);
        assert!(!reusable(
            state.held_update.lock().unwrap().as_ref().unwrap(),
            &pkg
        ));
        drop(take());
        assert!(!path.exists());
        fs::write(&path, b"verified")?;
        assert!(commit_when_ready(
            &state,
            false,
            || panic!("explicit install"),
            staged(),
            |_| Ok(())
        )?);
        Ok(())
    }

    #[test]
    fn temporary_locks_retry_but_missing_files_do_not() {
        let mut calls = 0;
        retry_move(|| {
            calls += 1;
            if calls == 1 {
                return Err(std::io::Error::from_raw_os_error(32));
            }
            Ok(())
        })
        .unwrap();
        assert_eq!(calls, 2);
        let err = retry_move(|| {
            calls += 1;
            Err(std::io::Error::from_raw_os_error(2))
        })
        .unwrap_err();
        assert_eq!(err.raw_os_error(), Some(2));
        assert_eq!(calls, 3);
    }
    #[test]
    fn file_rollback() -> Result<()> {
        let dir = std::env::temp_dir().join(Uuid::new_v4().to_string());
        fs::create_dir(&dir)?;
        let target = dir.join("launcher");
        let temp = dir.join("next");
        let backup = dir.join("backup");
        fs::write(&target, b"previous")?;
        assert!(replace_and_confirm(&target, &temp, &backup, || Ok(())).is_err());
        assert_eq!(fs::read(&target)?, b"previous");
        fs::write(&temp, b"new")?;
        assert!(replace_and_confirm(&target, &temp, &backup, || anyhow::bail!("timeout")).is_err());
        assert_eq!(fs::read(&target)?, b"previous");
        assert_eq!(fs::read(&temp)?, b"new");
        replace_and_confirm(&target, &temp, &backup, || Ok(()))?;
        assert_eq!(fs::read(&backup)?, b"previous");
        assert_eq!(fs::read(&target)?, b"new");
        let archive = dir.join("Backups");
        archive_previous(&backup, &archive)?;
        assert!(!backup.exists());
        fs::write(&backup, b"second")?;
        archive_previous(&backup, &archive)?;
        assert_eq!(fs::read(archive.join("previous.exe.bak"))?, b"second");
        assert_eq!(fs::read_dir(archive)?.count(), 1);
        fs::remove_dir_all(dir)?;
        Ok(())
    }
    #[test]
    fn versions() {
        let pack = |v| Package {
            v,
            url: String::new(),
            hash: String::new(),
            size: 1,
            mirror: None,
        };
        let releases = [[0, 8, 56], [0, 8, 59], [0, 8, 57], [0, 9, 0]];
        assert_eq!(
            previous(releases.into_iter().map(pack), [0, 8, 59])
                .unwrap()
                .v,
            [0, 8, 57]
        );
        assert!(previous(releases.into_iter().map(pack), [0, 8, 56]).is_none());
        assert!(version("v0.8.0").unwrap() < installed());
        assert!(version("v0.7.5").unwrap() < installed());
        assert!(version("v0.8.0-beta").is_none());
        assert!(version("v0.08.0").is_none())
    }
    #[test]
    #[ignore]
    fn github() {
        let mut release: Value = client()
            .get(format!(
                "https://api.github.com/repos/{REPO}/releases/tags/v0.8.0"
            ))
            .send()
            .unwrap()
            .json()
            .unwrap();
        assert!(verify(&release, [0, 7, 5]).is_some());
        release["assets"][0]["digest"] = json!(format!("sha256:{}", "0".repeat(64)));
        assert!(verify(&release, [0, 7, 5]).is_none());
    }
}
