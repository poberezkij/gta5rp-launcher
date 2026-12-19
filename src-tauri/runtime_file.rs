//! Shared by the portable bootstrapper and the isolated fault tests.
use std::{
    fs,
    io::{self, Write},
    path::Path,
};

pub fn extract(path: &Path, bytes: &[u8]) -> io::Result<()> {
    write_component(path, bytes.len(), |file| file.write_all(bytes))
}

fn write_component(
    path: &Path,
    size: usize,
    write: impl FnOnce(&mut fs::File) -> io::Result<()>,
) -> io::Result<()> {
    let temp = path.with_extension(format!("{}.tmp", std::process::id()));
    let explain = |e: io::Error| {
        if matches!(e.raw_os_error(), Some(39 | 112)) {
            io::Error::other(format!(
                "Недостаточно места для распаковки. Для компонента нужно {} МиБ в папке {}.",
                size.div_ceil(1024 * 1024),
                path.parent().unwrap().display()
            ))
        } else {
            e
        }
    };
    let mut writer = fs::OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(&temp)
        .map_err(explain)?;
    let result = write(&mut writer).and_then(|_| writer.sync_all());
    drop(writer);
    if let Err(e) = result.and_then(|_| fs::rename(&temp, path)) {
        let _ = fs::remove_file(temp);
        if path.exists() {
            // Another instance may have published it. Caller verifies every byte.
            return Ok(());
        }
        return Err(explain(e));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn full_disk_mid_write_only_removes_our_scratch_file() -> io::Result<()> {
        let root = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        fs::create_dir(&root)?;
        let dst = root.join("orbit_core.dll");
        let old = root.join("previous.dll");
        fs::write(&old, b"old")?;
        let err = write_component(&dst, 32 * 1024 * 1024, |file| {
            file.write_all(b"partial")?;
            Err(io::Error::from_raw_os_error(112))
        })
        .unwrap_err();
        assert!(err.to_string().contains("32 МиБ"));
        assert_eq!(fs::read_dir(&root)?.count(), 1);
        assert_eq!(fs::read(&old)?, b"old");
        let foreign = dst.with_extension(format!("{}.tmp", std::process::id()));
        fs::write(&foreign, b"foreign")?;
        assert!(extract(&dst, b"test").is_err());
        assert_eq!(fs::read(&foreign)?, b"foreign");
        fs::remove_file(foreign)?;
        extract(&dst, b"test")?;
        assert_eq!(fs::read(&dst)?, b"test");
        fs::remove_file(dst)?;
        fs::remove_file(old)?;
        fs::remove_dir(root)
    }
}
