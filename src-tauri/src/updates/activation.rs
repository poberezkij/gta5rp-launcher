//! Windows restart handshake and replacement. The backup rotates only after
//! the child confirms that its UI is ready.
use super::{
    backup, digest, installed, platform, replace::replace_and_confirm, send, Package, State,
    Version, Window, VERSION,
};
use anyhow::{ensure, Result};
use serde_json::json;
use std::{fs, os::windows::fs::OpenOptionsExt, path::Path};
use tauri::Manager;
use uuid::Uuid;
use windows_sys::Win32::{Foundation::*, System::Threading::*};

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

pub(super) fn activate(w: &Window, p: &Package, target: &Path, temp: &Path) -> Result<()> {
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
        let mut reason = "Новая версия не ответила за 45 секунд.";
        for _ in 0..90 {
            match unsafe { WaitForSingleObject(handle.0, 500) } {
                WAIT_OBJECT_0 => return Ok(()),
                WAIT_TIMEOUT => (),
                _ => {
                    reason = "Windows не смогла проверить готовность новой версии.";
                    break;
                }
            }
            if child.try_wait()?.is_some() {
                anyhow::bail!("Новая версия закрылась до завершения запуска.");
            }
        }
        // Only the child spawned here can be stopped on failed startup.
        if child.try_wait()?.is_none() {
            child.kill()?;
            child.wait()?;
        }
        anyhow::bail!(reason)
    })?;
    // The parent still runs from this file. Rotate it only after the new UI responds.
    // If Windows refuses a move, keep the original backup available for recovery.
    let receipt = w.state::<State>().rollback_receipt.lock().unwrap().clone();
    if archive_previous(&backup, &backup::dir(), temp, p.v, receipt.as_ref()).is_err() {
        eprintln!("Не удалось обновить локальную резервную копию лаунчера.");
    }
    Ok(())
}
fn archive_previous(
    backup: &Path,
    dir: &Path,
    scratch: &Path,
    destination: Version,
    receipt: Option<&serde_json::Value>,
) -> Result<()> {
    // A repair replaces a damaged EXE. A downgrade replaces a newer EXE that
    // cannot serve as a previous patch either. Keep the existing backup and
    // its signed receipt together. The original, now vacant, staging path
    // belongs to HeldPackage and is cleaned up when Windows releases the file.
    if destination > installed() {
        let proof = receipt.ok_or_else(|| anyhow::anyhow!("Нет подписи установленного выпуска"))?;
        backup::rotate(dir, backup, installed(), destination, proof)?;
    }
    fs::rename(backup, scratch)?;
    Ok(())
}
// Temporary file locks are common just after process exit. Wait only on the
// installer worker, and only for transient Windows access/sharing errors.
pub(super) fn retry_move(mut action: impl FnMut() -> std::io::Result<()>) -> std::io::Result<()> {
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

#[cfg(test)]
mod tests {
    use super::*;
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
    fn repair_keeps_the_existing_offline_backup() -> Result<()> {
        let dir = std::env::temp_dir().join(Uuid::new_v4().to_string());
        fs::create_dir(&dir)?;
        let saved = dir.join("previous.exe.bak");
        let replaced = dir.join("replaced.bak");
        let scratch = dir.join("stage.download");
        fs::write(&saved, b"known previous release")?;
        for version in [installed(), [0, 0, 1]] {
            fs::write(&replaced, b"not a rollback candidate")?;
            archive_previous(&replaced, &dir, &scratch, version, None)?;
            assert_eq!(fs::read(&saved)?, b"known previous release");
            assert_eq!(fs::read(&scratch)?, b"not a rollback candidate");
            fs::remove_file(&scratch)?;
        }
        fs::remove_file(saved)?;
        fs::remove_dir(dir)?;
        Ok(())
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
        fs::create_dir(&archive)?;
        fs::write(archive.join("previous.exe.bak"), b"keep")?;
        fs::write(archive.join("previous.json"), b"keep-proof")?;
        assert!(archive_previous(&backup, &archive, &temp, [u32::MAX; 3], None).is_err());
        assert_eq!(fs::read(&backup)?, b"previous");
        assert_eq!(fs::read(archive.join("previous.exe.bak"))?, b"keep");
        assert_eq!(fs::read(archive.join("previous.json"))?, b"keep-proof");
        fs::remove_dir_all(dir)?;
        Ok(())
    }
}
