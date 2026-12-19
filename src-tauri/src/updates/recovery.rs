//! Explicit repair and safe-mode rollback. Both paths use the same staged installation.
use super::{
    apply, backup, executable, feed, installed, matches_package, preview, published, send, version,
    Install, Package, State, Version, Window, VERSION,
};
use anyhow::{ensure, Context, Result};
use serde_json::json;
use tauri::Manager;

pub(super) fn previous(
    packages: impl Iterator<Item = Package>,
    current: Version,
) -> Option<Package> {
    packages.filter(|p| p.v < current).max_by_key(|p| p.v)
}

fn require_recovery(w: &Window) -> Result<()> {
    ensure!(
        w.state::<State>().recovery && !preview(),
        "Доступно только при безопасном запуске"
    );
    Ok(())
}

fn rollback_package(w: &Window) -> Result<Package> {
    require_recovery(w)?;
    let feed = feed::load(None, installed()).context("Не удалось проверить предыдущие выпуски")?;
    previous(
        feed.rows.iter().filter_map(|row| feed.package(row, [0; 3])),
        installed(),
    )
    .context("Предыдущий подписанный выпуск не найден")
}

fn checked_backup(w: &Window) -> Result<Package> {
    require_recovery(w)?;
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
