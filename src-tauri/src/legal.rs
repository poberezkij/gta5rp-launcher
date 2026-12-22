//! Local, versioned decisions. Settings imports and web storage cannot grant consent.
use crate::{preview, startup, updates, State, Window};
use anyhow::{ensure, Result};
use serde_json::json;
use sha2::{Digest, Sha256};
use std::{
    fs,
    path::{Path, PathBuf},
    sync::atomic::Ordering,
    time::UNIX_EPOCH,
};
use tauri::Manager;

pub const TERMS: &str = include_str!("../../ui/legal/terms.txt");

fn location() -> PathBuf {
    PathBuf::from(std::env::var_os("LOCALAPPDATA").unwrap())
        .join(r"GTA5RP Launcher\Agreements\terms-v1.json")
}
fn digest(text: &str) -> String {
    format!("{:x}", Sha256::digest(text.replace('\r', "").as_bytes()))
}

pub fn recorded(path: &Path, text: &str) -> bool {
    let Some(value) = fs::read_to_string(path)
        .ok()
        .filter(|v| v.len() <= 512)
        .and_then(|v| serde_json::from_str::<serde_json::Value>(&v).ok())
    else {
        return false;
    };
    value["sha256"] == digest(text) && value["acceptedAt"].as_u64().is_some_and(|t| t > 0)
}
pub fn record(path: &Path, text: &str) -> Result<()> {
    let data = json!({"acceptedAt":UNIX_EPOCH.elapsed()?.as_secs(), "sha256":digest(text), "version":crate::VERSION});
    fs::create_dir_all(path.parent().unwrap())?;
    fs::write(path, serde_json::to_vec(&data)?)?;
    ensure!(recorded(path, text), "Не удалось сохранить выбор");
    Ok(())
}
pub fn accepted() -> bool {
    !preview() && recorded(&location(), TERMS)
}

pub fn permitted(state: &State, cmd: &str) -> bool {
    state.accepted.load(Ordering::Acquire) || matches!(cmd, "close" | "min" | "max")
}

// The visible consent screen is a usable UI. Never wait for a human on the updater timeout.
#[tauri::command]
pub async fn agreement(window: Window, action: String) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || handle_agreement(window, action))
        .await
        .map_err(|_| "Не удалось обработать выбор".to_owned())?
}

fn handle_agreement(window: Window, action: String) -> Result<bool, String> {
    let state = window.state::<State>();
    if window.label() != "main" {
        return Err("Неожиданный запрос соглашения".into());
    }
    let accepted = state.accepted.load(Ordering::Acquire);
    if action == "status" || (action == "accept" && accepted) {
        return Ok(accepted);
    }
    match action.as_str() {
        "startupError" => {
            // The event channel may have failed before consent. Do not mark the UI ready.
            if !preview() {
                window.show().map_err(|e| e.to_string())?;
                let _ = window.set_focus();
            }
        }
        "shown" if !state.started.load(Ordering::Acquire) => {
            if !preview() {
                window.show().map_err(|e| e.to_string())?;
                let _ = window.set_focus();
            }
            startup::ready();
            state.rendered.store(true, Ordering::Release);
            if !crate::safe_mode() {
                updates::signal();
            }
        }
        "accept" if !accepted && state.rendered.load(Ordering::Acquire) => {
            if !preview() {
                record(&location(), TERMS).map_err(|_| {
                    "Не удалось сохранить выбор. Проверьте доступ к локальным данным."
                })?;
            }
            state.accepted.store(true, Ordering::Release);
        }
        _ => return Err("Сначала откройте условия".into()),
    }
    Ok(state.accepted.load(Ordering::Acquire))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn terms_receipt_tracks_version() -> Result<()> {
        let path =
            std::env::temp_dir().join(format!("launcher-terms-{}.json", uuid::Uuid::new_v4()));
        assert!(!recorded(&path, TERMS));
        fs::write(&path, "yes")?;
        assert!(!recorded(&path, TERMS));
        record(&path, TERMS)?;
        assert!(recorded(&path, &TERMS.replace('\n', "\r\n")));
        assert!(!recorded(&path, &format!("{TERMS}changed")));
        fs::remove_file(path)?;
        Ok(())
    }
    #[test]
    fn no_active_commands_before_agreement() {
        let s = State::default();
        for cmd in [
            "ready",
            "refresh",
            "server2:Legacy",
            "download",
            "history",
            "autoOn",
            "ping:server1",
            "profile",
        ] {
            assert!(!permitted(&s, cmd));
        }
        assert!(permitted(&s, "close") && permitted(&s, "min") && permitted(&s, "max"));
        s.accepted.store(true, Ordering::Release);
        assert!(permitted(&s, "ready"));
    }
}
