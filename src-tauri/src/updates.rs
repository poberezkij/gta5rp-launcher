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
use std::io::{Read, Seek, Write};
use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
use std::{
    fs,
    path::Path,
    sync::atomic::Ordering,
    time::{Duration, Instant},
};
use tauri::Manager;
use uuid::Uuid;
use windows_sys::Win32::{Foundation::*, System::Threading::*};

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
    size: u64,
    hash: String,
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
    let sig = Signature::from_slice(&STANDARD.decode(encoded).ok()?).ok()?;
    let key = VerifyingKey::from_public_key_der(&STANDARD.decode(PUBLIC).ok()?).ok()?;
    key.verify(
        format!("{REPO}|{tag}|{FILE}|sha256:{hash}").as_bytes(),
        &sig,
    )
    .ok()?;
    Some(Package {
        v,
        url,
        size,
        hash: hash.into(),
    })
}
pub fn history(w: &Window) -> Result<()> {
    let state = w.state::<State>();
    let _guard = state.release_lock.lock().unwrap();
    let data: Vec<Value> = serde_json::from_str(&cache::text(&format!(
        "https://api.github.com/repos/{REPO}/releases?per_page=30"
    ))?)?;
    let current = installed();
    let package = data
        .iter()
        .filter_map(|r| verify(r, current))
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
        json!({"history":items,"available":available,"updateSize":size,"unsigned":unsigned}),
    );
    Ok(())
}
pub fn monitor(w: Window) {
    let Ok(probe) = reqwest::blocking::Client::builder()
        .user_agent("GTA5RP-Launcher")
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(10))
        .build()
    else {
        return;
    };
    let s = w.state::<State>();
    let mut last = Instant::now();
    loop {
        std::thread::sleep(Duration::from_secs(30));
        if !s.watch.load(Ordering::Acquire) || s.installing.load(Ordering::Acquire) {
            continue;
        }
        let current = s
            .package
            .lock()
            .unwrap()
            .as_ref()
            .map(|p| p.v)
            .unwrap_or_else(installed);
        let newer = probe
            .head(format!("https://github.com/{REPO}/releases/latest"))
            .send()
            .ok()
            .and_then(|r| {
                let url = r.headers().get("location")?.to_str().ok()?;
                version(url.strip_prefix(&format!("https://github.com/{REPO}/releases/tag/"))?)
            })
            .is_some_and(|v| v > current);
        if last.elapsed().as_secs() >= 1800 || newer && last.elapsed().as_secs() >= 30 {
            if history(&w).is_err() {
                send(&w, json!({"releaseError":true}))
            }
            last = Instant::now();
            if newer {
                std::thread::sleep(Duration::from_secs(60))
            }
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

fn space_for_update(free: u64, size: u64) -> Result<()> {
    ensure!(
        free >= size.saturating_add(8 * 1024 * 1024),
        "Недостаточно места для обновления. Освободите не менее {} МБ.",
        (size + 8 * 1024 * 1024)
            .saturating_sub(free)
            .div_ceil(1024 * 1024)
    );
    Ok(())
}
fn check_space(target: &Path, size: u64) -> Result<()> {
    let dir = target.parent().context("Нет папки лаунчера")?;
    let mut free = 0;
    let ok = unsafe {
        windows_sys::Win32::Storage::FileSystem::GetDiskFreeSpaceExW(
            platform::wide(dir.as_os_str()).as_ptr(),
            &mut free,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
        )
    };
    ensure!(
        ok != 0,
        "Не удалось проверить свободное место в папке лаунчера"
    );
    space_for_update(free, size)
}

fn download(w: &Window, p: &Package, file: &mut fs::File) -> Result<()> {
    for attempt in 1..=2 {
        if attempt > 1 {
            send(w, json!({"progress":0,"phase":"retry"}));
            std::thread::sleep(Duration::from_secs(2));
            file.rewind()?;
            file.set_len(0)?;
        }
        let response = client()
            .get(&p.url)
            .timeout(Duration::from_secs(480))
            .send();
        let mut src = match response {
            Ok(r) if r.status().is_success() => r,
            Ok(r) if r.status().is_server_error() && attempt == 1 => continue,
            Err(e) if attempt == 1 && (e.is_timeout() || e.is_connect() || e.is_request()) => {
                continue
            }
            _ => anyhow::bail!("Не удалось скачать обновление с GitHub. Проверьте соединение."),
        };
        let complete = copy_package(&mut src, file, p.size, |bytes, speed| {
            send(
                w,
                json!({"progress":(bytes*100/p.size).min(99),"phase":"download","speed":speed as u64,"eta":((p.size-bytes) as f64/speed).ceil() as u64}),
            );
        })?;
        if complete {
            return Ok(());
        }
    }
    anyhow::bail!("Загрузка прервалась дважды. Проверьте соединение и повторите обновление.")
}
fn copy_package(
    src: &mut impl Read,
    file: &mut impl Write,
    size: u64,
    mut progress: impl FnMut(u64, f64),
) -> Result<bool> {
    let mut buf = [0; 65536];
    let (mut bytes, mut last) = (0, 0);
    let started = Instant::now();
    loop {
        let n = match src.read(&mut buf) {
            Ok(0) => return Ok(bytes == size),
            Ok(n) => n,
            Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(_) => return Ok(false),
        };
        bytes += n as u64;
        ensure!(bytes <= size, "Размер обновления не совпадает с релизом");
        file.write_all(&buf[..n])
            .context("Не удалось записать обновление на диск")?;
        let percent = bytes * 100 / size;
        if percent > last {
            last = percent;
            progress(
                bytes,
                bytes as f64 / started.elapsed().as_secs_f64().max(0.001),
            );
        }
    }
}
fn install_file(w: &Window, p: &Package, target: &Path, temp: &Path) -> Result<()> {
    ensure!(
        target
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("exe"))
            && target.metadata()?.file_attributes() & 0x400 == 0,
        "Нужен локальный EXE"
    );
    check_space(target, p.size)?;
    let mut file = fs::OpenOptions::new()
        .create_new(true)
        .read(true)
        .write(true)
        .share_mode(0)
        .open(temp)?;
    download(w, p, &mut file)?;
    send(w, json!({"progress":100,"phase":"verify"}));
    file.sync_all()?;
    ensure!(
        file.metadata()?.len() == p.size && digest(&mut file)? == p.hash,
        "Не совпадает SHA-256"
    );
    drop(file);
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
    let _ = archive_previous(&backup, &crate::folder().join("Backups"));
    Ok(())
}
fn archive_previous(backup: &Path, dir: &Path) -> std::io::Result<()> {
    fs::create_dir_all(dir)?;
    fs::rename(backup, dir.join("previous.exe.bak"))
}
fn replace_and_confirm(
    target: &Path,
    temp: &Path,
    backup: &Path,
    confirm: impl FnOnce() -> Result<()>,
) -> Result<()> {
    ensure!(!backup.exists(), "Резервная копия уже существует");
    fs::rename(target, backup)?;
    let replacement = fs::rename(temp, target);
    let replaced = replacement.is_ok();
    let result = replacement
        .map_err(anyhow::Error::from)
        .and_then(|_| confirm());
    if result.is_err() {
        if replaced {
            fs::rename(target, temp)
                .with_context(|| format!("Закройте лаунчер и восстановите {}", backup.display()))?
        }
        fs::rename(backup, target)
            .with_context(|| format!("Восстановите файл {}", backup.display()))?;
        return result.context("Обновление не удалось. Восстановлена предыдущая версия лаунчера.");
    }
    result
}
fn published(tag: &str) -> Result<Package> {
    let raw = cache::text(&format!(
        "https://api.github.com/repos/{REPO}/releases/tags/{tag}"
    ))
    .context("Не удалось получить релиз с GitHub")?;
    let release: Value = serde_json::from_str(&raw)?;
    let package = verify(&release, [0; 3]).context("Подпись релиза не подтверждена")?;
    ensure!(Some(package.v) == version(tag), "Версия не совпадает");
    Ok(package)
}
pub fn integrity() -> Result<()> {
    let package = published(&format!("v{VERSION}"))?;
    let mut file = fs::File::open(executable()?)?;
    ensure!(
        file.metadata()?.len() == package.size && digest(&mut file)? == package.hash,
        "Файл отличается от релиза. Закройте приложение и повторно установите лаунчер из GitHub."
    );
    Ok(())
}
pub fn previous_patch() -> Option<String> {
    let [a, b, c] = installed();
    Some(format!("{a}.{b}.{}", c.checked_sub(1)?))
}
pub fn recover(w: &Window) -> Result<()> {
    let state = w.state::<State>();
    ensure!(
        state.recovery && !preview(),
        "Доступно только при безопасном запуске"
    );
    let _guard = state.release_lock.lock().unwrap();
    let version = previous_patch().context("Нет предыдущего исправления")?;
    let pkg = published(&format!("v{version}"))?;
    apply(w, &state, &pkg)
}
pub fn install(w: &Window, expected: &str) -> Result<()> {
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
    apply(w, &s, &pkg)
}
fn apply(w: &Window, s: &State, pkg: &Package) -> Result<()> {
    let target = executable()?;
    let temp = target.with_extension(format!("exe.{}.download", Uuid::new_v4()));
    s.installing.store(true, Ordering::Release);
    send(w, json!({"progress":0}));
    let result = install_file(w, pkg, &target, &temp);
    let _ = fs::remove_file(temp);
    s.installing.store(false, Ordering::Release);
    if result.is_ok() {
        w.app_handle().exit(0)
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn limits_and_incomplete_downloads() {
        assert!(space_for_update(1024, 1024).is_err());
        assert!(space_for_update(10 * 1024 * 1024, 1024).is_ok());
        let copy = |size| copy_package(&mut &b"abc"[..], &mut Vec::new(), size, |_, _| {});
        assert!(copy(2).is_err());
        assert!(copy(3).unwrap());
        assert!(!copy(4).unwrap());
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
        if let Some(patch) = previous_patch() {
            assert!(version(&format!("v{patch}")).unwrap() < installed());
        }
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
