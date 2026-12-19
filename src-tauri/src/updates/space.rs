//! The portable EXE contains both DLLs uncompressed. Its signed size is an
//! upper bound for a fresh runtime, even when no old files can be reclaimed.
use super::platform;
use anyhow::{ensure, Context, Result};
use std::{
    fs,
    path::{Path, PathBuf},
};
use windows_sys::Win32::Storage::FileSystem::{
    GetDiskFreeSpaceExW, GetVolumeNameForVolumeMountPointW, GetVolumePathNameW,
};

const MIB: u64 = 1024 * 1024;
struct Disk {
    id: [u16; 64],
    free: u64,
}

fn disk(dir: &Path) -> Result<Disk> {
    let dir = platform::wide(dir.canonicalize()?);
    let mut mount = vec![0u16; 32768];
    let mut id = [0; 64];
    let mut free = 0;
    let ok = unsafe {
        GetVolumePathNameW(dir.as_ptr(), mount.as_mut_ptr(), mount.len() as u32) != 0
            && GetVolumeNameForVolumeMountPointW(mount.as_ptr(), id.as_mut_ptr(), id.len() as u32)
                != 0
            && GetDiskFreeSpaceExW(
                dir.as_ptr(),
                &mut free,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
            ) != 0
    };
    ensure!(ok, "Не удалось проверить свободное место на диске");
    Ok(Disk { id, free })
}

fn require(free: u64, size: u64, purpose: &str) -> Result<()> {
    let required = size.saturating_add(8 * MIB);
    ensure!(
        free >= required,
        "Недостаточно места для {purpose}. Нужно {} МиБ, освободите ещё {} МиБ.",
        required.div_ceil(MIB),
        required.saturating_sub(free).div_ceil(MIB)
    );
    Ok(())
}

fn budget(app: &Disk, runtime: &Disk, package: u64, unpack: u64) -> Result<()> {
    if app.id == runtime.id {
        require(
            app.free.min(runtime.free),
            package.saturating_add(unpack),
            "обновления и распаковки",
        )
    } else {
        require(app.free, package, "обновления в папке лаунчера")?;
        require(runtime.free, unpack, "распаковки в LocalAppData")
    }
}

pub(super) fn check(target: &Path, package: u64, unpack: u64) -> Result<()> {
    let runtime = PathBuf::from(std::env::var_os("LOCALAPPDATA").context("Нет LocalAppData")?)
        .join(r"GTA5RP Launcher\Runtime");
    fs::create_dir_all(&runtime)?;
    budget(
        &disk(target.parent().context("Нет папки лаунчера")?)?,
        &disk(&runtime)?,
        package,
        unpack,
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn preflight_counts_both_files_on_their_volumes() -> Result<()> {
        let volume = |id, size: u64| Disk {
            id: [id; 64],
            free: size * MIB,
        };
        let size = 39_708_672;
        let err = budget(&volume(1, 50), &volume(1, 50), size, size).unwrap_err();
        assert!(err.to_string().contains("84 МиБ"));
        assert!(budget(&volume(1, 50), &volume(2, 50), size, size).is_ok());
        assert!(budget(&volume(1, 100), &volume(2, 30), size, size).is_err());
        assert!(budget(&volume(1, 30), &volume(2, 100), size, size).is_err());
        assert!(budget(&volume(1, 50), &volume(1, 50), 0, size).is_ok());
        let local = disk(&std::env::temp_dir())?;
        assert!(local.id[0] != 0);
        Ok(())
    }
}
