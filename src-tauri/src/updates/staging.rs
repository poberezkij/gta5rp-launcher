//! Prepare the candidate EXE without holding the game launch gate.
use super::{
    backup, digest, send, space, transfer, Cancelled, HeldPackage, Package, State, Window,
};
use anyhow::{ensure, Context, Result};
use serde_json::json;
use std::{
    fs,
    os::windows::fs::{MetadataExt, OpenOptionsExt},
    path::Path,
};
use tauri::Manager;
use uuid::Uuid;

pub(super) fn matches_package(path: &Path, p: &Package) -> Result<bool> {
    let mut file = fs::File::open(path).context("Не удалось прочитать файл лаунчера")?;
    Ok(file.metadata()?.len() == p.size && digest(&mut file)? == p.hash)
}

pub(super) fn reusable(held: &HeldPackage, pkg: &Package) -> bool {
    held.hash == pkg.hash
        && held
            .path
            .symlink_metadata()
            .is_ok_and(|m| m.is_file() && m.file_attributes() & 0x400 == 0)
        && matches_package(&held.path, pkg).unwrap_or(false)
}

fn check_target(target: &Path) -> Result<()> {
    let metadata = target.symlink_metadata()?;
    ensure!(
        target
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("exe"))
            && metadata.is_file()
            && metadata.file_attributes() & 0x400 == 0,
        "Нужен локальный EXE"
    );
    Ok(())
}

pub(super) fn prepare(
    w: &Window,
    target: &Path,
    pkg: &Package,
    offline: bool,
) -> Result<HeldPackage> {
    check_target(target)?;
    let saved = w.state::<State>().held_update.lock().unwrap().take();
    if !offline {
        if let Some(held) = saved.filter(|h| reusable(h, pkg)) {
            return Ok(held);
        }
        transfer::cleanup_downloads(target);
    } else {
        drop(saved);
    }
    space::check(target, pkg.size, pkg.size)?;
    let fresh = HeldPackage {
        path: target.with_extension(format!("exe.{}.download", Uuid::new_v4())),
        hash: pkg.hash.clone(),
    };
    if offline {
        send(w, json!({"progress":0,"phase":"verify"}));
        backup::stage(&backup::dir(), pkg, &fresh.path)?;
    } else if let Err(e) = download_file(w, pkg, target, &fresh.path) {
        if e.is::<transfer::Interrupted>() || e.is::<Cancelled>() {
            transfer::save_prefix(&fresh.path, target, pkg);
        }
        return Err(e);
    }
    Ok(fresh)
}

fn download_file(w: &Window, p: &Package, target: &Path, temp: &Path) -> Result<()> {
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
    let result = transfer::download(p, target, &mut file, &state.download, |event| {
        send(w, event)
    });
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_regular_exe_can_be_updated() -> Result<()> {
        let dir = std::env::temp_dir().join(format!("{}.exe", Uuid::new_v4()));
        fs::create_dir(&dir)?;
        let file = dir.join("launcher.EXE");
        let text = dir.join("launcher.txt");
        fs::write(&file, b"example")?;
        fs::write(&text, b"example")?;
        assert!(check_target(&dir).is_err());
        assert!(check_target(&text).is_err());
        check_target(&file)?;
        fs::remove_file(file)?;
        fs::remove_file(text)?;
        fs::remove_dir(dir)?;
        Ok(())
    }
}
