const PUBLIC: &str = "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEoqObxKAZ1McKYskBI8bfV6B7G9c58rGczGCiOJCTa0e6QsTuTc9egTW5CdO34BrXUns6w04VJvaD+Z54td7+AA==";
const FIRST_V2: Version = [0, 9, 20];
const LEGACY_PUBLIC: &str = "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEUSQ/eaRXSPj2FAGkD0fksNW59DcMIrt2oJLuIRwbaDUwh83LatMATcOs72XjwuYfDk5LHGjgnzALg/URvfdA9Q==";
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
use std::{fs, path::Path, sync::atomic::Ordering};
use tauri::Manager;

mod activation;
mod backup;
mod feed;
mod recovery;
mod replace;
mod space;
mod staging;
#[cfg(test)]
mod tests;
mod transfer;

use activation::{activate, retry_move};
pub use activation::{restarting, signal};
pub use recovery::{previous_patch, recover, repair};
#[cfg(test)]
use replace::replace_and_confirm;
use staging::matches_package;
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
    size: u64,
    hash: String,
}
fn verify_signature(legacy: bool, message: &[u8], encoded: &str) -> Option<()> {
    let sig = Signature::from_slice(&STANDARD.decode(encoded).ok()?).ok()?;
    fn parse(public: &str) -> Option<VerifyingKey> {
        VerifyingKey::from_public_key_der(&STANDARD.decode(public).ok()?).ok()
    }
    use std::sync::LazyLock;
    static CURRENT: LazyLock<Option<VerifyingKey>> = LazyLock::new(|| parse(PUBLIC));
    static LEGACY: LazyLock<Option<VerifyingKey>> = LazyLock::new(|| parse(LEGACY_PUBLIC));
    let key = if legacy { &LEGACY } else { &CURRENT };
    key.as_ref()?.verify(message, &sig).ok()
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
        v < FIRST_V2,
        format!("{REPO}|{tag}|{FILE}|sha256:{hash}").as_bytes(),
        encoded,
    )?;
    Some(Package {
        v,
        url,
        size,
        hash: hash.into(),
    })
}
// Catalog metadata is for display only. Package verification is independent.
fn release_entry(row: &Value) -> Option<Value> {
    if row["draft"] != false || row["prerelease"] != false {
        return None;
    }
    let tag = row["tag_name"].as_str()?;
    version(tag)?;
    let date = row["published_at"].as_str()?.trim();
    if date.is_empty() {
        return None;
    }
    let body = row["body"]
        .as_str()
        .unwrap_or_default()
        .split("<!--")
        .next()?
        .split("SHA-256")
        .next()?
        .trim();
    Some(json!({"tag":tag, "date":date, "body":body}))
}

pub fn history(w: &Window) -> Result<()> {
    let state = w.state::<State>();
    let _guard = state.release_lock.lock().unwrap();
    let current = installed();
    let floor = state
        .package
        .lock()
        .unwrap()
        .as_ref()
        .map_or(current, |pkg| pkg.v);
    let data = &feed::load(None, floor)?;
    if let Some(proof) = backup::receipt(data, current) {
        *state.rollback_receipt.lock().unwrap() = Some(proof);
    }
    let package = data
        .iter()
        .filter_map(|r| verify(r, current))
        .max_by_key(|p| p.v);
    let available = package
        .as_ref()
        .map(|p| format!("{}.{}.{}", p.v[0], p.v[1], p.v[2]));
    let mut items: Vec<_> = data.iter().filter_map(release_entry).collect();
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
        json!({"history":items,"releaseSource":"github","available":available,"updateSize":size,"unsigned":unsigned}),
    );
    Ok(())
}
pub fn report_failure(w: &Window) {
    send(w, json!({"releaseError":true,"retryAt":feed::retry_at()}))
}
// No network request here. An unfocused game still needs the event so
// the UI can defer one check until exit. Never wake a hidden WebView.
fn release_tick(s: &State) -> bool {
    s.watch.load(Ordering::Acquire)
        && !s.hidden.load(Ordering::Acquire)
        && !s.installing.load(Ordering::Acquire)
}

pub fn monitor(w: Window) {
    let s = w.state::<State>();
    loop {
        std::thread::sleep(feed::interval());
        if release_tick(&s) {
            // Share the in-flight guard, timeout and reconnect handling with manual checks.
            send(&w, json!({"releaseCheckDue":true}));
        }
    }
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

fn published(tag: &str) -> Result<Package> {
    let feed = feed::load(Some(tag), installed()).context("Не удалось получить выпуск")?;
    let row = feed
        .iter()
        .find(|r| r["tag_name"] == tag)
        .context("Версия не совпадает")?;
    verify(row, [0; 3]).context("Подпись релиза не подтверждена")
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
        if crate::game::busy(&s.game, 0)? {
            send(w, json!({"installDeferred":expected}));
            return Ok(());
        }
    }
    let allowed_game = if deferred {
        0
    } else {
        crate::game::running_pid()?
    };
    // A long gap between upgrades can put the installed version outside the
    // latest 30 entries. Never fetch this during polling or inside launch_gate.
    if s.rollback_receipt.lock().unwrap().is_none() {
        let proof = backup::exact_receipt(installed(), |tag| feed::github(Some(tag)));
        *s.rollback_receipt.lock().unwrap() = proof;
    }
    apply(w, &s, &pkg, Install::Update { allowed_game })
}

// The launcher may start another game while the download is running. Serialize
// only the final decision and swap with launch commands, never the download.
fn commit_when_ready(
    state: &State,
    mode: Install,
    busy: impl FnOnce(u32) -> Result<bool>,
    package: HeldPackage,
    activate: impl FnOnce(&Path) -> Result<()>,
) -> Result<bool> {
    let gate = state.game.launch_guard();
    if let Install::Update { allowed_game } = mode {
        if gate.is_err() || busy(allowed_game)? {
            *state.held_update.lock().unwrap() = Some(package);
            return Ok(false);
        }
    }
    let _gate = gate.map_err(|_| anyhow::anyhow!("Дождитесь завершения запуска игры."))?;
    activate(&package.path)?;
    Ok(true)
}

enum Install {
    Now,
    Update { allowed_game: u32 },
    Offline,
}

fn apply(w: &Window, s: &State, pkg: &Package, mode: Install) -> Result<()> {
    let target = executable()?;
    s.installing.store(true, Ordering::Release);
    let result = (|| {
        let package = staging::prepare(w, &target, pkg, matches!(mode, Install::Offline))?;
        // Available space can change during transfer or while waiting for GTA.
        space::check(&target, 0, pkg.size)?;
        commit_when_ready(
            s,
            mode,
            |allowed| crate::game::busy(&s.game, allowed),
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
