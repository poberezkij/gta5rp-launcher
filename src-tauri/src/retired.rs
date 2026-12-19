//! Retire the pre-0.8.89 local session and unsent diagnostics. No network or credential reads.
use std::{fs, path::Path};
use windows_sys::Win32::Security::Credentials::{CredDeleteW, CRED_TYPE_GENERIC};

pub(super) fn cleanup() {
    let target: Vec<u16> = "5RP Hub/Launcher/session-v1"
        .encode_utf16()
        .chain([0])
        .collect();
    // Only the launcher's obsolete generic credential for the current Windows user.
    unsafe {
        CredDeleteW(target.as_ptr(), CRED_TYPE_GENERIC, 0);
    }
    discard_queue(&crate::folder().join("Diagnostics"));
}

fn discard_queue(dir: &Path) {
    use std::os::windows::fs::MetadataExt;
    use windows_sys::Win32::Storage::FileSystem::FILE_ATTRIBUTE_REPARSE_POINT;
    let Ok(meta) = dir.symlink_metadata() else {
        return;
    };
    if !meta.is_dir() || meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if (matches!(name, "consent-v1" | "consent-v2")
            || name
                .strip_suffix(".json")
                .is_some_and(|id| uuid::Uuid::parse_str(id).is_ok()))
            && entry.file_type().is_ok_and(|t| t.is_file())
        {
            let _ = fs::remove_file(path);
        }
    }
}

#[test]
fn discard_only_old_queue_entries() -> std::io::Result<()> {
    let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
    fs::create_dir(&dir)?;
    let queued = dir.join(format!("{}.json", uuid::Uuid::new_v4()));
    fs::write(&queued, "{}")?;
    fs::write(dir.join("consent-v2"), "{}")?;
    fs::write(dir.join("notes.json"), "{}")?;
    discard_queue(&dir);
    discard_queue(&dir);
    assert!(!queued.exists() && !dir.join("consent-v2").exists());
    assert!(dir.join("notes.json").exists());
    fs::remove_file(dir.join("notes.json"))?;
    fs::remove_dir(dir)
}
