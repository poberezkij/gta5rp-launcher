//! Keep the shortcut target present even if the updater exits between steps.
use super::{platform, retry_move};
use anyhow::{ensure, Context, Result};
use std::io;
use std::os::windows::{fs::OpenOptionsExt, io::AsRawHandle};
use std::{fs, path::Path};
use windows_sys::Win32::Storage::FileSystem::{
    FileRenameInfoEx, SetFileInformationByHandle, DELETE, FILE_RENAME_INFO,
};

// FILE_RENAME_REPLACE_IF_EXISTS | FILE_RENAME_POSIX_SEMANTICS permits
// replacing an open executable while its existing image stays mapped.
fn replace(source: &Path, target: &Path) -> io::Result<()> {
    let source = fs::OpenOptions::new().access_mode(DELETE).open(source)?;
    let name = platform::wide(target);
    let len = (name.len() - 1) * 2;
    let size = std::mem::size_of::<FILE_RENAME_INFO>() + len;
    let mut buffer = vec![0usize; size.div_ceil(std::mem::size_of::<usize>())];
    let info = buffer.as_mut_ptr().cast::<FILE_RENAME_INFO>();
    // The aligned, zeroed allocation includes the full trailing UTF-16 name.
    unsafe {
        (*info).Anonymous.Flags = 1 | 2;
        (*info).FileNameLength = len as u32;
        std::ptr::copy_nonoverlapping(
            name.as_ptr(),
            std::ptr::addr_of_mut!((*info).FileName).cast(),
            name.len(),
        );
        if SetFileInformationByHandle(
            source.as_raw_handle(),
            FileRenameInfoEx,
            info.cast(),
            size as u32,
        ) == 0
        {
            return Err(io::Error::last_os_error());
        }
    }
    Ok(())
}

pub(super) fn replace_and_confirm(
    target: &Path,
    temp: &Path,
    backup: &Path,
    confirm: impl FnOnce() -> Result<()>,
) -> Result<()> {
    swap(target, temp, backup, confirm, |_| {})
}

fn swap(
    target: &Path,
    temp: &Path,
    backup: &Path,
    confirm: impl FnOnce() -> Result<()>,
    step: impl Fn(&str),
) -> Result<()> {
    ensure!(
        target.parent() == backup.parent() && target.parent() == temp.parent(),
        "Разные папки обновления"
    );
    // Never rename the live executable away. Refuse an unsafe fallback on
    // file systems without hard links or atomic replacement of an open file.
    retry_move(|| fs::hard_link(target, backup)).context(
        "Не удалось создать резервную ссылку. Закройте лаунчер и запустите скачанный установщик.",
    )?;
    step("backup");
    if let Err(e) = retry_move(|| replace(temp, target)) {
        let _ = fs::remove_file(backup);
        return Err(e).context(
            "Не удалось заменить файл лаунчера. Закройте лаунчер и запустите скачанный установщик.",
        );
    }
    step("published");
    if let Err(e) = confirm() {
        let _ = fs::hard_link(target, temp);
        step("rollback");
        retry_move(|| replace(backup, target))
            .with_context(|| format!("Восстановите файл {}", backup.display()))?;
        step("restored");
        return Err(e).context("Обновление не удалось. Восстановлена предыдущая версия лаунчера.");
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{io::Write, process::Command};

    #[test]
    fn crash_worker() {
        let Some(stop) = std::env::var_os("HUB_TEST_SWAP_STEP") else {
            return;
        };
        let exe = std::env::current_exe().unwrap();
        assert_eq!(exe.file_name().unwrap(), "swap-fixture.exe");
        swap(
            &exe,
            &exe.with_extension("download"),
            &exe.with_extension("bak"),
            || anyhow::bail!("simulated startup error"),
            |point| {
                if stop == point {
                    std::process::exit(91)
                }
            },
        )
        .unwrap();
    }

    #[test]
    fn shortcut_survives_process_exit_during_publish_and_rollback() -> Result<()> {
        let original = std::env::current_exe()?;
        let root = std::env::temp_dir().join(format!("запуск {}", uuid::Uuid::new_v4()));
        fs::create_dir(&root)?;
        let exe = root.join("swap-fixture.exe");
        let temp = exe.with_extension("download");
        let backup = exe.with_extension("bak");
        let old = super::super::digest(&mut fs::File::open(&original)?)?;
        for point in ["backup", "published", "rollback", "restored"] {
            fs::copy(&original, &exe)?;
            fs::copy(&original, &temp)?;
            fs::OpenOptions::new()
                .append(true)
                .open(&temp)?
                .write_all(b"new")?;
            let new = super::super::digest(&mut fs::File::open(&temp)?)?;
            let status = Command::new(&exe)
                .args([
                    "--exact",
                    "updates::replace::tests::crash_worker",
                    "--nocapture",
                ])
                .env("HUB_TEST_SWAP_STEP", point)
                .status()?;
            assert_eq!(status.code(), Some(91), "interruption at {point}");
            let expected = if matches!(point, "backup" | "restored") {
                &old
            } else {
                &new
            };
            assert_eq!(&super::super::digest(&mut fs::File::open(&exe)?)?, expected);
            assert!(Command::new(&exe)
                .args(["--list", "--exact", "no_test"])
                .status()?
                .success());
            for path in [&exe, &temp, &backup] {
                if path.exists() {
                    retry_move(|| fs::remove_file(path))?;
                }
            }
        }
        fs::remove_dir(root)?;
        Ok(())
    }
}
