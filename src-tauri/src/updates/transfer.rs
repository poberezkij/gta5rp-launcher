//! Signed-package transport. A saved prefix is untrusted until the complete digest matches.
use super::{client, digest, feed, send, Package, Window};
use anyhow::{ensure, Context, Result};
use reqwest::{
    header::{CONTENT_RANGE, RANGE},
    StatusCode,
};
use serde_json::json;
use std::{
    fs,
    io::{Read, Seek, Write},
    os::windows::fs::{MetadataExt, OpenOptionsExt},
    path::{Path, PathBuf},
    time::{Duration, Instant},
};
use uuid::Uuid;

#[derive(Default)]
pub struct Download(std::sync::Mutex<Option<(Uuid, bool)>>);

impl Download {
    pub(super) fn begin(&self) -> Uuid {
        let id = Uuid::new_v4();
        *self.0.lock().unwrap() = Some((id, false));
        id
    }
    pub fn cancel(&self, token: &str) {
        let mut current = self.0.lock().unwrap();
        if let Some((id, cancelled)) = current.as_mut() {
            if Uuid::parse_str(token).is_ok_and(|value| value == *id) {
                *cancelled = true;
            }
        }
    }
    fn cancelled(&self) -> bool {
        matches!(*self.0.lock().unwrap(), Some((_, true)))
    }
    // Seal the download before verification. A late click cannot cancel a replacement.
    pub(super) fn finish(&self) -> bool {
        matches!(self.0.lock().unwrap().take(), Some((_, true)))
    }
}

pub(super) fn cleanup_downloads(target: &Path) {
    let (Some(dir), Some(name)) = (target.parent(), target.file_stem().and_then(|s| s.to_str()))
    else {
        return;
    };
    let Ok(files) = fs::read_dir(dir) else { return };
    let prefix = format!("{name}.exe.");
    for item in files.flatten() {
        let file_name = item.file_name();
        let Some(name) = file_name.to_str().and_then(|s| s.strip_prefix(&prefix)) else {
            continue;
        };
        let scratch = name.strip_suffix(".download").is_some_and(|t| {
            Uuid::parse_str(t).is_ok_and(|id| id.to_string() == t && id.get_version_num() == 4)
        });
        let partial = name
            .strip_suffix(".partial")
            .is_some_and(|h| h.len() == 64 && h.bytes().all(|c| c.is_ascii_hexdigit()));
        if !scratch && !partial {
            continue;
        }
        let Ok(meta) = item.metadata() else { continue };
        if meta.is_file()
            && meta.file_attributes() & 0x400 == 0
            && meta
                .modified()
                .ok()
                .and_then(|t| t.elapsed().ok())
                .is_some_and(|age| age >= Duration::from_secs(86400))
        {
            let _ = fs::remove_file(item.path());
        }
    }
}

fn partial_path(target: &Path, p: &Package) -> PathBuf {
    target.with_extension(format!("exe.{}.partial", p.hash))
}

fn read_prefix(path: &Path, file: &mut fs::File, size: u64) -> Result<u64> {
    let Ok(meta) = path.symlink_metadata() else {
        return Ok(0);
    };
    if !meta.is_file() || meta.file_attributes() & 0x400 != 0 || meta.len() >= size {
        return Ok(0);
    }
    let Ok(source) = fs::OpenOptions::new()
        .read(true)
        .share_mode(1)
        .custom_flags(windows_sys::Win32::Storage::FileSystem::FILE_FLAG_OPEN_REPARSE_POINT)
        .open(path)
    else {
        return Ok(0);
    };
    let copied = std::io::copy(&mut source.take(meta.len()), file)
        .context("Не удалось прочитать сохранённую часть обновления")?;
    Ok(copied)
}

// Only resume a range that reaches the declared end of this exact package.
// A normal 200 means the server ignored Range and sent the whole file.
fn response_offset(
    status: StatusCode,
    range: Option<&str>,
    length: Option<u64>,
    offset: u64,
    size: u64,
) -> Option<u64> {
    let start = match status {
        StatusCode::OK if range.is_none() => 0,
        StatusCode::PARTIAL_CONTENT
            if offset > 0
                && offset < size
                && range == Some(format!("bytes {offset}-{}/{size}", size - 1).as_str()) =>
        {
            offset
        }
        _ => return None,
    };
    length.is_none_or(|n| n == size - start).then_some(start)
}

#[derive(Debug)]
pub(super) struct Interrupted;
impl std::fmt::Display for Interrupted {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Загрузка прервалась. Проверьте соединение и повторите попытку.")
    }
}
impl std::error::Error for Interrupted {}

pub(super) fn save_prefix(temp: &Path, target: &Path, p: &Package) {
    if fs::metadata(temp).is_ok_and(|m| m.len() > 0 && m.len() < p.size) {
        let _ = fs::rename(temp, partial_path(target, p));
    }
}

pub(super) fn download(
    w: &Window,
    p: &Package,
    target: &Path,
    file: &mut fs::File,
    gate: &Download,
) -> Result<()> {
    let partial = partial_path(target, p);
    read_prefix(&partial, file, p.size)?;
    let _ = fs::remove_file(&partial);
    let primary = p.mirror.as_ref();
    let mut invalid = false;
    for attempt in 0..4 {
        ensure!(!gate.cancelled());
        let offset = file.stream_position()?;
        let mirror = if attempt % 2 == 0 { primary } else { None };
        let source = if mirror.is_some() {
            "5rphub.ru"
        } else {
            "GitHub"
        };
        if attempt > 0 {
            send(
                w,
                json!({"progress":(offset*100/p.size).min(99),"phase":"retry","bytes":offset,"total":p.size,"source":source}),
            );
            for _ in 0..(5 << attempt) {
                std::thread::sleep(Duration::from_millis(100));
                ensure!(!gate.cancelled());
            }
        }
        let request = match mirror {
            Some(url) => feed::mirror_client()?.get(url),
            None => client().get(&p.url),
        }
        .timeout(Duration::from_secs(90));
        let request = if offset > 0 {
            request.header(RANGE, format!("bytes={offset}-"))
        } else {
            request
        };
        let Ok(mut src) = request.send() else {
            continue;
        };
        let Some(start) = response_offset(
            src.status(),
            src.headers()
                .get(CONTENT_RANGE)
                .map(|h| h.to_str().unwrap_or("")),
            src.content_length(),
            offset,
            p.size,
        ) else {
            if matches!(
                src.status(),
                StatusCode::RANGE_NOT_SATISFIABLE | StatusCode::PARTIAL_CONTENT
            ) {
                reset(file)?;
            }
            continue;
        };
        if start == 0 && offset > 0 {
            reset(file)?;
        }
        let complete = copy_package(
            &mut src,
            file,
            p.size,
            start,
            || gate.cancelled(),
            |bytes, speed| {
                send(
                    w,
                    json!({"progress":(bytes*100/p.size).min(99),"phase":"download","speed":speed as u64,
                "bytes":bytes,"total":p.size,"source":source,"eta":((p.size-bytes) as f64/speed).ceil() as u64}),
                );
            },
        );
        if complete.as_ref().is_err_and(|e| e.is::<Oversized>()) {
            invalid = true;
            reset(file)?;
            continue;
        }
        if complete? || file.stream_position()? == p.size {
            if digest(file)? == p.hash {
                return Ok(());
            }
            invalid = true;
            reset(file)?;
        }
    }
    ensure!(
        !invalid,
        "Файл обновления не прошёл проверку целостности. Установка отменена."
    );
    Err(Interrupted.into())
}

fn reset(file: &mut fs::File) -> Result<()> {
    file.rewind()?;
    file.set_len(0)?;
    Ok(())
}

#[derive(Debug)]
struct Oversized;
impl std::fmt::Display for Oversized {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Размер обновления не совпадает с релизом")
    }
}
impl std::error::Error for Oversized {}

fn copy_package(
    src: &mut impl Read,
    file: &mut impl Write,
    size: u64,
    start: u64,
    cancelled: impl Fn() -> bool,
    mut progress: impl FnMut(u64, f64),
) -> Result<bool> {
    let mut buf = [0; 65536];
    let (mut bytes, mut last) = (start, 0);
    let started = Instant::now();
    loop {
        ensure!(!cancelled());
        let n = match src.read(&mut buf) {
            Ok(0) => return Ok(bytes == size),
            Ok(n) => n,
            Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(_) => return Ok(false),
        };
        bytes += n as u64;
        ensure!(bytes <= size, Oversized);
        file.write_all(&buf[..n])
            .context("Не удалось записать обновление на диск")?;
        let percent = bytes * 100 / size;
        if percent > last {
            last = percent;
            progress(
                bytes,
                (bytes - start) as f64 / started.elapsed().as_secs_f64().max(0.001),
            );
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn exact_range_or_clean_restart() {
        let partial = StatusCode::PARTIAL_CONTENT;
        assert_eq!(
            response_offset(partial, Some("bytes 3-9/10"), Some(7), 3, 10),
            Some(3)
        );
        assert_eq!(
            response_offset(StatusCode::OK, None, Some(10), 3, 10),
            Some(0)
        );
        assert_eq!(response_offset(StatusCode::OK, None, Some(7), 3, 10), None);
        for bad in [
            None,
            Some("bytes 4-9/10"),
            Some("bytes 3-8/10"),
            Some("bytes 3-9/11"),
        ] {
            assert_eq!(response_offset(partial, bad, None, 3, 10), None);
        }
        assert_eq!(
            response_offset(partial, Some("bytes 3-9/10"), Some(10), 3, 10),
            None
        );
        assert_eq!(
            response_offset(StatusCode::RANGE_NOT_SATISFIABLE, None, None, 3, 10),
            None
        );
    }
    #[test]
    fn resumes_after_disconnect_without_overwriting_other_packages() -> Result<()> {
        let dir = std::env::temp_dir().join(Uuid::new_v4().to_string());
        fs::create_dir(&dir)?;
        let target = dir.join("launcher.exe");
        let p = Package {
            v: [0, 8, 59],
            url: String::new(),
            mirror: None,
            size: 6,
            hash: "b".repeat(64),
        };
        let other = Package {
            hash: "a".repeat(64),
            ..p.clone()
        };
        let temp = dir.join("download");
        let mut f = fs::File::create_new(&temp)?;
        assert!(!copy_package(
            &mut &b"abc"[..],
            &mut f,
            6,
            0,
            || false,
            |_, _| {}
        )?);
        drop(f);
        save_prefix(&temp, &target, &p);
        let mut f = fs::File::create_new(&temp)?;
        assert_eq!(
            read_prefix(&partial_path(&target, &other), &mut f, p.size)?,
            0
        );
        let offset = read_prefix(&partial_path(&target, &p), &mut f, p.size)?;
        assert_eq!(offset, 3);
        assert!(copy_package(
            &mut &b"def"[..],
            &mut f,
            6,
            offset,
            || false,
            |n, _| assert_eq!(n, 6)
        )?);
        drop(f);
        assert_eq!(fs::read(&temp)?, b"abcdef");
        fs::remove_dir_all(dir)?;
        Ok(())
    }
    #[test]
    fn cancellation_belongs_to_one_download() {
        let handle = Download::default();
        let first = handle.begin().to_string();
        handle.cancel(&first);
        assert!(handle.cancelled());
        assert!(handle.finish());
        handle.begin();
        handle.cancel(&first);
        assert!(!handle.cancelled());
        assert!(!handle.finish());
        let next = handle.begin().to_string();
        assert!(!handle.finish());
        handle.cancel(&next);
        assert!(!handle.cancelled());
        let mut dest = Vec::new();
        let result = copy_package(&mut &b"abc"[..], &mut dest, 3, 0, || true, |_, _| {});
        assert!(result.is_err() && dest.is_empty());
    }
    #[test]
    fn cleanup_preserves_other_files() -> Result<()> {
        use super::super::FILE;
        let dir = std::env::temp_dir().join(Uuid::new_v4().to_string());
        fs::create_dir(&dir)?;
        let target = dir.join(FILE);
        let fresh = target.with_extension(format!("exe.{}.download", Uuid::new_v4()));
        let stale = target.with_extension(format!("exe.{}.download", Uuid::new_v4()));
        let other = dir.join(format!("other.exe.{}.download", Uuid::new_v4()));
        let invalid = target.with_extension("exe.unknown.download");
        let backup = target.with_extension("exe.bak");
        let partial = target.with_extension(format!("exe.{}.partial", "c".repeat(64)));
        for file in [&partial, &other, &invalid, &stale, &backup] {
            fs::File::create_new(file)?.set_modified(std::time::SystemTime::UNIX_EPOCH)?;
        }
        fs::write(&fresh, b"")?;
        cleanup_downloads(&target);
        assert!(!stale.exists() && !partial.exists());
        for path in [other, invalid, backup, fresh] {
            fs::remove_file(path)?;
        }
        fs::remove_dir(dir)?;
        Ok(())
    }
    #[test]
    fn limits_and_incomplete_downloads() {
        use super::super::space_for_update;
        assert!(space_for_update(1024, 1024).is_err());
        assert!(space_for_update(10 * 1024 * 1024, 1024).is_ok());
        let copy = |size| {
            copy_package(
                &mut &b"abc"[..],
                &mut Vec::new(),
                size,
                0,
                || false,
                |_, _| {},
            )
        };
        assert!(copy(2).is_err());
        assert!(copy(3).unwrap());
        assert!(!copy(4).unwrap());
    }
}
