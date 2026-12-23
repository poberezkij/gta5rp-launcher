use crate::{folder, platform, preview, Window};
use anyhow::Result;
use std::{
    fs,
    path::{Path, PathBuf},
};
use webview2_com::Microsoft::Web::WebView2::Win32::*;
use windows_core::{w, Interface, PCWSTR};

pub struct Profile {
    pub path: PathBuf,
    pub fresh: bool,
}

pub fn profile() -> Result<Profile> {
    let dest = folder().join(if preview() {
        "TauriPreview"
    } else {
        "TauriWebView"
    });
    let legacy = folder().join(if preview() { "Preview" } else { "WebView" });
    prepare(dest, &legacy)
}

// The old process keeps WebView2 open until it receives our ready event.
// Seed a separate profile once, without copying locks, cookies or credentials.
fn prepare(dest: PathBuf, legacy: &Path) -> Result<Profile> {
    let mut profile = Profile {
        path: dest,
        fresh: false,
    };
    let dest = &profile.path;
    if !matches!(dest.try_exists(), Ok(false)) {
        return Ok(profile);
    }
    let storage = Path::new(r"EBWebView\Default\Local Storage\leveldb");
    let source = legacy.join(storage);
    match fs::metadata(&source) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            profile.fresh = true;
            return Ok(profile);
        }
        Ok(metadata) if metadata.is_dir() => {}
        _ => return Ok(profile),
    }
    let staging = dest.with_file_name(format!("Import-{}", uuid::Uuid::new_v4()));
    let files = staging.join(storage);
    let result = (|| -> Result<()> {
        fs::create_dir_all(&files)?;
        let allowed = regex::Regex::new(r"^(CURRENT|MANIFEST-[0-9]+|[0-9]+\.(log|ldb|sst))$")?;
        for entry in fs::read_dir(source)? {
            let entry = entry?;
            if entry.file_type()?.is_file()
                && allowed.is_match(&entry.file_name().to_string_lossy())
            {
                fs::copy(entry.path(), files.join(entry.file_name()))?;
            }
        }
        fs::rename(&staging, dest)?;
        Ok(())
    })();
    if result.is_err() {
        let _ = fs::remove_dir_all(&staging);
        if !dest.exists() {
            result?;
        }
    }
    Ok(profile)
}

// This generated local page runs on the old launcher's origin in the new profile.
// It copies only launcher preferences to the new origin. No network request.
#[tauri::command]
pub async fn legacy(window: Window) -> Result<bool, String> {
    if crate::safe_mode() {
        return Ok(false);
    }
    tauri::async_runtime::spawn_blocking(move || transfer(window))
        .await
        .map_err(|_| "Не удалось перенести настройки".to_owned())?
}

fn transfer(window: Window) -> Result<bool, String> {
    if window.label() != "main" {
        return Ok(false);
    }
    let root = folder().join("Migration");
    fs::create_dir_all(&root).map_err(|e| e.to_string())?;
    fs::write(root.join("transfer.html"), include_str!("../transfer.html"))
        .map_err(|e| e.to_string())?;
    window
        .with_webview(move |platform| unsafe {
            let result = (|| -> windows_core::Result<()> {
                let view = platform.controller().CoreWebView2()?;
                let mapping: ICoreWebView2_3 = view.cast()?;
                let path = platform::wide(&root);
                mapping.SetVirtualHostNameToFolderMapping(
                    w!("orbit.invalid"),
                    PCWSTR(path.as_ptr()),
                    COREWEBVIEW2_HOST_RESOURCE_ACCESS_KIND_DENY,
                )?;
                view.Navigate(w!("https://orbit.invalid/transfer.html"))?;
                Ok(())
            })();
            if result.is_err() {
                let _ = platform
                    .controller()
                    .CoreWebView2()
                    .and_then(|v| v.Navigate(w!("http://tauri.localhost/index.html#skip")));
            }
        })
        .map_err(|e| e.to_string())?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_new_profile_without_legacy_storage_can_skip_transfer() -> Result<()> {
        let root = std::env::temp_dir().join(format!("migration-{}", uuid::Uuid::new_v4()));
        let dest = root.join("new");
        let legacy = root.join("old");
        let storage = Path::new(r"EBWebView\Default\Local Storage\leveldb");
        assert!(prepare(dest.clone(), &legacy)?.fresh);
        assert!(!dest.exists());
        fs::create_dir_all(legacy.join(storage))?;
        fs::write(legacy.join(storage).join("CURRENT"), "old")?;
        fs::write(legacy.join(storage).join("LOCK"), "skip")?;
        assert!(!prepare(dest.clone(), &legacy)?.fresh);
        assert_eq!(fs::read(dest.join(storage).join("CURRENT"))?, b"old");
        assert!(!dest.join(storage).join("LOCK").exists());
        // The previous run may have stopped before the browser imported its data.
        assert!(!prepare(dest, &root.join("missing"))?.fresh);
        fs::remove_dir_all(root)?;
        Ok(())
    }
}
