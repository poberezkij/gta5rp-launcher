//! Check the local updater or fetch the exact upstream installer, never a URL supplied by the UI.
use super::library::local;
use crate::{platform::wide, State};
use anyhow::{ensure, Context, Result};
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File, OpenOptions},
    io::{Read, Write},
    os::windows::{
        fs::OpenOptionsExt,
        io::{AsRawHandle, FromRawHandle, OwnedHandle},
    },
    path::{Path, PathBuf},
    time::Duration,
};
use windows_sys::Win32::{
    Foundation::{ERROR_CANCELLED, WAIT_TIMEOUT},
    System::Threading::WaitForSingleObject,
    UI::Shell::{ShellExecuteExW, SEE_MASK_NOASYNC, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW},
};

const SOURCES: [&str; 2] = [
    "https://cdn.rgsvc.io/updater/prerelease/updater.exe",
    "https://cdn-r2.rgsvc.io/updater/prerelease/updater.exe",
];
// Pinned RAGE MP bootstrapper from SOURCES. Review every upstream change.
const SHA256: &str = "e99dc30f5e776d61857e555cc9f2b003f671a8ec4a193faa521219fe8a5c7a6a";
const LENGTH: u64 = 967680;

fn check_installer(size: u64, hash: impl std::fmt::LowerHex) -> Result<()> {
    ensure!(
        size == LENGTH && format!("{hash:x}") == SHA256,
        "Изменился установщик RAGE MP. Файл не запущен. Проверьте обновления лаунчера."
    );
    Ok(())
}

fn verified(input: impl Read) -> Result<Vec<u8>> {
    let mut bytes = Vec::with_capacity(LENGTH as usize);
    input.take(LENGTH + 1).read_to_end(&mut bytes)?;
    check_installer(bytes.len() as u64, Sha256::digest(&bytes))?;
    Ok(bytes)
}

fn download() -> Result<Vec<u8>> {
    let http = reqwest::blocking::Client::builder()
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(5))
        .timeout(Duration::from_secs(20))
        .build()?;
    // The primary CDN redirects to the second host. Never follow arbitrary Location values.
    for url in SOURCES {
        if let Ok(response) = http.get(url).send() {
            if response.status() == reqwest::StatusCode::OK {
                match verified(response) {
                    // A broken stream can be retried on the other pinned CDN.
                    // A completed but untrusted payload must fail immediately.
                    Err(e) if e.is::<std::io::Error>() => continue,
                    result => return result,
                }
            }
        }
    }
    anyhow::bail!("Сервер загрузки RAGE MP недоступен. Проверьте соединение и повторите попытку.")
}

pub(super) fn installing(state: &State) -> bool {
    installer_pid(state).is_some()
}
pub(super) fn installer_pid(state: &State) -> Option<u32> {
    let mut slot = state.rage_installer.lock().unwrap();
    if let Some(proc) = slot.as_ref() {
        if unsafe { WaitForSingleObject(proc.as_raw_handle(), 0) } == WAIT_TIMEOUT {
            return Some(unsafe {
                windows_sys::Win32::System::Threading::GetProcessId(proc.as_raw_handle())
            });
        }
        *slot = None;
    }
    None
}

pub(super) struct Setup {
    pub dir: PathBuf,
    cleanup: bool,
}

impl Setup {
    pub fn prepare() -> Result<Self> {
        ensure!(!crate::preview(), "Установка отключена в предпросмотре");
        let root = PathBuf::from(std::env::var_os("LOCALAPPDATA").context("Нет папки приложений")?)
            .join("5RPHub");
        ensure!(local(&root), "Нужна локальная папка для RAGE MP");
        let bytes = download()?;
        Self::stage(&root, &bytes).context("Не удалось сохранить установщик RAGE MP. Проверьте свободное место и доступ к папке приложений.")
    }

    pub fn existing(client: &Path) -> Result<Self> {
        let dir = client.parent().context("Нет папки RAGE MP")?.to_owned();
        ensure!(
            local(&dir) && dir.join("updater.exe").is_file(),
            "Не найден updater.exe рядом с ragemp_v.exe"
        );
        Ok(Self {
            dir,
            cleanup: false,
        })
    }

    fn stage(root: &Path, bytes: &[u8]) -> Result<Self> {
        fs::create_dir_all(root)?;
        // Never mix an elevated installer with files from an unrelated installation.
        let dir = root.join(format!("RAGEMP-{}", uuid::Uuid::new_v4().simple()));
        fs::create_dir(&dir)?;
        let setup = Self { dir, cleanup: true };
        let mut file = OpenOptions::new()
            .create_new(true)
            .write(true)
            .share_mode(0)
            .open(setup.dir.join("updater.exe"))?;
        file.write_all(bytes)?;
        file.sync_all()?;
        // Match the GTA5RP channel only in our own new directory.
        let mut config = OpenOptions::new()
            .create_new(true)
            .write(true)
            .open(setup.dir.join("config.xml"))?;
        config.write_all(
            b"<?xml version=\"1.0\" encoding=\"UTF-8\"?>\r\n<channel>prerelease</channel>",
        )?;
        Ok(setup)
    }

    pub(super) fn lock(&self) -> Result<File> {
        let mut file = OpenOptions::new()
            .read(true)
            .share_mode(1)
            .open(self.dir.join("updater.exe"))?;
        // Discovery runs again on focus. Hash the locked file without copying
        // the entire installer into a temporary buffer on every scan.
        let mut hash = Sha256::new();
        let size = std::io::copy(&mut (&mut file).take(LENGTH + 1), &mut hash)?;
        check_installer(size, hash.finalize()).context("Локальный updater.exe не прошёл проверку. Выберите другую папку RAGE MP или повторите запуск для восстановления.")?;
        Ok(file)
    }

    pub fn start_after_consent(&mut self, state: &State) -> Result<()> {
        ensure!(!crate::preview(), "Установка отключена в предпросмотре");
        // Keep the verified file read-only until ShellExecuteEx returns from consent.
        let _verified_file = self.lock()?;
        let file = wide(self.dir.join("updater.exe"));
        let verb = wide("open");
        let dir = wide(&self.dir);
        let mut info = SHELLEXECUTEINFOW {
            cbSize: std::mem::size_of::<SHELLEXECUTEINFOW>() as u32,
            fMask: SEE_MASK_NOCLOSEPROCESS | SEE_MASK_NOASYNC,
            lpVerb: verb.as_ptr(),
            lpFile: file.as_ptr(),
            lpDirectory: dir.as_ptr(),
            // First installation needs a visible download window and consent.
            nShow: if self.dir.join("ragemp_v.exe").is_file() {
                windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWMINNOACTIVE
            } else {
                windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL
            },
            ..Default::default()
        };
        // The installer manifest requests elevation. Windows presents its normal consent UI.
        let init = unsafe {
            use windows::Win32::System::Com::{CoInitializeEx, COINIT_APARTMENTTHREADED};
            CoInitializeEx(None, COINIT_APARTMENTTHREADED)
        };
        let ok = unsafe { ShellExecuteExW(&mut info) };
        let error = std::io::Error::last_os_error();
        if init.is_ok() {
            unsafe { windows::Win32::System::Com::CoUninitialize() };
        }
        if ok == 0 {
            if error.raw_os_error() == Some(ERROR_CANCELLED as i32) {
                anyhow::bail!("Запуск RAGE MP отменён в Windows.")
            }
            return Err(error).context("Windows не запустила установщик RAGE MP");
        }
        self.cleanup = false;
        if !info.hProcess.is_null() {
            let proc = unsafe { OwnedHandle::from_raw_handle(info.hProcess) };
            *state.rage_installer.lock().unwrap() = Some(proc);
        }
        Ok(())
    }
}

impl Drop for Setup {
    fn drop(&mut self) {
        if self.cleanup {
            let _ = fs::remove_file(self.dir.join("config.xml"));
            let _ = fs::remove_file(self.dir.join("updater.exe"));
            let _ = fs::remove_dir(&self.dir);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_short_oversized_and_modified_downloads() {
        for size in [0, LENGTH - 1, LENGTH, LENGTH + 1] {
            let err = verified(vec![0u8; size as usize].as_slice()).unwrap_err();
            assert!(err.to_string().contains("Изменился установщик RAGE MP"));
        }
    }
    #[test]
    fn unverified_existing_updater_and_resources_are_untouched() -> Result<()> {
        let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().simple().to_string());
        fs::create_dir(&dir)?;
        let updater = dir.join("updater.exe");
        let assets = dir.join("client_resources");
        fs::create_dir(&assets)?;
        fs::write(&updater, b"existing")?;
        let mut existing = Setup::existing(&dir.join("ragemp_v.exe"))?;
        let state = State::default();
        assert!(existing.start_after_consent(&state).is_err());
        assert!(!installing(&state));
        drop(existing);
        assert!(assets.is_dir());
        assert_eq!(fs::read(&updater)?, b"existing");
        fs::remove_dir(assets)?;
        fs::remove_file(updater)?;
        fs::remove_dir(dir)?;
        Ok(())
    }
    #[test]
    fn cancelled_setup_leaves_other_files_alone() -> Result<()> {
        let root = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        fs::create_dir(&root)?;
        fs::write(root.join("updater.exe"), "existing")?;
        let attempt = Setup::stage(&root, b"invalid")?;
        assert!(attempt.lock().is_err());
        assert!(fs::read_to_string(attempt.dir.join("config.xml"))?
            .contains("<channel>prerelease</channel>"));
        let target = attempt.dir.clone();
        drop(attempt);
        assert!(!target.exists());
        assert_eq!(fs::read(root.join("updater.exe"))?, b"existing");
        fs::remove_file(root.join("updater.exe"))?;
        fs::remove_dir(root)?;
        Ok(())
    }
    #[test]
    #[ignore]
    fn rage_bootstrapper_download_and_readback() -> Result<()> {
        let bytes = download()?;
        let setup = Setup::stage(&std::env::temp_dir(), &bytes)?;
        setup.lock()?;
        assert_eq!(fs::read_dir(&setup.dir)?.count(), 2);
        assert!(fs::read_to_string(setup.dir.join("config.xml"))?
            .contains("<channel>prerelease</channel>"));
        let target = setup.dir.clone();
        fs::write(setup.dir.join("updater.exe"), b"modified")?;
        assert!(setup.lock().is_err());
        drop(setup);
        assert!(!target.exists());
        Ok(())
    }
}
