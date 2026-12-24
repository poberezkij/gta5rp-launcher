//! Signed-package transport. A saved prefix is untrusted until the complete digest matches.
use super::{digest, Cancelled, Package};
use anyhow::{ensure, Context, Result};
use reqwest::{
    header::{CONTENT_RANGE, RANGE},
    StatusCode,
};
use serde_json::json;
use std::{
    fs,
    future::{poll_fn, Future},
    io::{Read, Seek, Write},
    os::windows::fs::{MetadataExt, OpenOptionsExt},
    path::{Path, PathBuf},
    task::{Poll, Waker},
    time::{Duration, Instant},
};
use uuid::Uuid;

struct Active {
    id: Uuid,
    cancelled: bool,
    waiting: Option<Waker>,
}

#[derive(Default)]
pub struct Download(std::sync::Mutex<Option<Active>>);

impl Download {
    pub(super) fn begin(&self) -> Uuid {
        let id = Uuid::new_v4();
        *self.0.lock().unwrap() = Some(Active {
            id,
            cancelled: false,
            waiting: None,
        });
        id
    }
    pub fn cancel(&self, token: &str) {
        let wake = {
            let mut current = self.0.lock().unwrap();
            let Some(active) = current.as_mut() else {
                return;
            };
            if Uuid::parse_str(token).ok() != Some(active.id) {
                return;
            }
            active.cancelled = true;
            active.waiting.take()
        };
        if let Some(waiting) = wake {
            waiting.wake();
        }
    }

    fn cancelled(&self) -> bool {
        self.0.lock().unwrap().as_ref().is_some_and(|s| s.cancelled)
    }

    // The blocking installer worker drives one request at a time. Wake its
    // pending send/read on cancel so it drops the future and the connection,
    // instead of waiting for a stalled network or leaving a reader thread.
    async fn wait<F: Future>(&self, io: F) -> Result<F::Output> {
        let mut io = std::pin::pin!(io);
        poll_fn(|cx| {
            {
                let mut current = self.0.lock().unwrap();
                let Some(active) = current.as_mut().filter(|s| !s.cancelled) else {
                    return Poll::Ready(Err(Cancelled.into()));
                };
                if active
                    .waiting
                    .as_ref()
                    .is_none_or(|w| !w.will_wake(cx.waker()))
                {
                    active.waiting = Some(cx.waker().clone());
                }
            }
            io.as_mut().poll(cx).map(Ok)
        })
        .await
    }

    // Seal the download before verification. A late click cannot cancel a replacement.
    pub(super) fn finish(&self) -> bool {
        self.0.lock().unwrap().take().is_some_and(|s| s.cancelled)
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

fn prefix_len(path: &Path, size: u64) -> u64 {
    path.symlink_metadata()
        .ok()
        .filter(|m| m.is_file() && m.file_attributes() & 0x400 == 0 && m.len() < size)
        .map_or(0, |m| m.len())
}

fn read_prefix(path: &Path, file: &mut fs::File, size: u64) -> Result<u64> {
    let len = prefix_len(path, size);
    if len == 0 {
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
    let copied = std::io::copy(&mut source.take(len), file)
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
    let partial = partial_path(target, p);
    if prefix_len(temp, p.size) > prefix_len(&partial, p.size) {
        let _ = fs::rename(temp, partial);
    }
}

// Retry from byte zero after a broken range response.
#[derive(Default)]
struct Resume {
    full_only: bool,
}

impl Resume {
    fn offset(&self, bytes: u64) -> u64 {
        if self.full_only {
            0
        } else {
            bytes
        }
    }

    fn reject(&mut self, status: StatusCode) {
        if matches!(
            status,
            StatusCode::OK | StatusCode::RANGE_NOT_SATISFIABLE | StatusCode::PARTIAL_CONTENT
        ) {
            self.full_only = true;
        }
    }
}

fn request(p: &Package, offset: u64) -> Result<reqwest::RequestBuilder> {
    let client = reqwest::Client::builder()
        .user_agent(concat!("GTA5RP-Launcher/", env!("CARGO_PKG_VERSION")))
        .https_only(true)
        .connect_timeout(Duration::from_secs(5))
        // Slow connections can keep making progress. A stalled stream should
        // fail over much sooner than the overall deadline.
        .read_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(300));
    let request = client.build()?.get(&p.url);
    Ok(if offset > 0 {
        request.header(RANGE, format!("bytes={offset}-"))
    } else {
        request
    })
}

pub(super) fn download(
    p: &Package,
    target: &Path,
    file: &mut fs::File,
    gate: &Download,
    notify: impl Fn(serde_json::Value),
) -> Result<()> {
    download_with(
        p,
        target,
        file,
        gate,
        notify,
        std::thread::sleep,
        |requested| {
            let request = request(p, requested)?;
            let response =
                tauri::async_runtime::block_on(async { gate.wait(request.send()).await })?;
            Ok(response.ok().map(|src| (src.content_length(), src)))
        },
    )
}

fn download_with(
    p: &Package,
    target: &Path,
    file: &mut fs::File,
    gate: &Download,
    notify: impl Fn(serde_json::Value),
    sleep: impl Fn(Duration),
    mut receive: impl FnMut(u64) -> Result<Option<(Option<u64>, reqwest::Response)>>,
) -> Result<()> {
    let partial = partial_path(target, p);
    // Keep the last checkpoint across process exits and interrupted retries.
    let saved = read_prefix(&partial, file, p.size)? > 0;
    let mut using_saved = saved;
    let mut resume = Resume::default();
    let mut invalid = false;
    for attempt in 0..4 {
        ensure!(!gate.cancelled(), Cancelled);
        let offset = file.stream_position()?;
        let source = "GitHub";
        if attempt > 0 {
            notify(
                json!({"progress":(offset*100/p.size).min(99),"phase":"retry","bytes":offset,"total":p.size,"source":source}),
            );
            for _ in 0..(5 << attempt) {
                sleep(Duration::from_millis(100));
                ensure!(!gate.cancelled(), Cancelled);
            }
        }
        let requested = resume.offset(offset);
        notify(
            json!({"progress":(offset*100/p.size).min(99),"phase":"download","bytes":offset,"total":p.size,"source":source}),
        );
        let Some((length, mut src)) = receive(requested)? else {
            continue;
        };
        let Some(start) = response_offset(
            src.status(),
            src.headers()
                .get(CONTENT_RANGE)
                .map(|h| h.to_str().unwrap_or("")),
            length,
            requested,
            p.size,
        ) else {
            resume.reject(src.status());
            continue;
        };
        // A 200 replaces the staged bytes. Even subsequent ranges now
        // belong to the new response, not the saved prefix on disk.
        using_saved &= start > 0;
        if start == 0 && offset > 0 {
            reset(file)?;
            notify(
                json!({"progress":0,"phase":"download","bytes":0,"total":p.size,"source":source}),
            );
        }
        let complete = tauri::async_runtime::block_on(copy_package(
            &mut src,
            gate,
            file,
            p.size,
            start,
            |bytes, speed| {
                notify(
                    json!({"progress":(bytes*100/p.size).min(99),"phase":"download","speed":speed as u64,
                "bytes":bytes,"total":p.size,"source":source,"eta":((p.size-bytes) as f64/speed).ceil() as u64}),
                );
            },
        ));
        if complete.as_ref().is_err_and(|e| e.is::<Oversized>()) {
            invalid = true;
            reset(file)?;
            continue;
        }
        if complete? {
            let verified = digest(file)? == p.hash;
            if using_saved || (saved && verified) {
                let _ = fs::remove_file(&partial);
            }
            if verified {
                return Ok(());
            }
            invalid = true;
            reset(file)?;
        } else {
            // The new attempt ended early. Let staging keep its progress.
            invalid = false;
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

async fn copy_package(
    src: &mut reqwest::Response,
    gate: &Download,
    file: &mut impl Write,
    size: u64,
    start: u64,
    mut progress: impl FnMut(u64, f64),
) -> Result<bool> {
    let (mut bytes, mut last) = (start, start * 100 / size);
    let started = Instant::now();
    let mut notified = started;
    while let Ok(Some(buf)) = gate.wait(src.chunk()).await? {
        if buf.is_empty() {
            continue;
        }
        bytes += buf.len() as u64;
        ensure!(bytes <= size, Oversized);
        file.write_all(&buf)
            .context("Не удалось записать обновление на диск")?;
        let percent = bytes * 100 / size;
        if percent > last || notified.elapsed() >= Duration::from_secs(1) {
            last = percent;
            notified = Instant::now();
            progress(
                bytes,
                (bytes - start) as f64 / started.elapsed().as_secs_f64().max(0.001),
            );
        }
    }
    Ok(bytes == size)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn response(bytes: &'static [u8]) -> reqwest::Response {
        tauri::http::Response::new(bytes).into()
    }

    #[test]
    fn cancelled_stalled_request_wakes_immediately() {
        use std::{
            sync::{
                atomic::{AtomicBool, Ordering},
                Arc,
            },
            task::Wake,
        };
        struct Flag(AtomicBool);
        impl Wake for Flag {
            fn wake(self: Arc<Self>) {
                self.0.store(true, Ordering::SeqCst);
            }
        }
        let flag = Arc::new(Flag(AtomicBool::new(false)));
        let waker = Waker::from(flag.clone());
        let mut cx = std::task::Context::from_waker(&waker);
        let gate = Download::default();
        let token = gate.begin().to_string();
        let mut request = std::pin::pin!(gate.wait(std::future::pending::<()>()));
        assert!(request.as_mut().poll(&mut cx).is_pending());
        gate.cancel("unrelated");
        assert!(!flag.0.load(Ordering::SeqCst));
        gate.cancel(&token);
        assert!(flag.0.load(Ordering::SeqCst));
        assert!(
            matches!(request.as_mut().poll(&mut cx), Poll::Ready(Err(e)) if e.is::<Cancelled>())
        );
        assert!(gate.finish());
    }

    #[test]
    fn installer_worker_can_cancel_between_http_chunks() {
        let worker = tauri::async_runtime::spawn_blocking(|| {
            let gate = Download::default();
            let token = gate.begin().to_string();
            let mut out = Vec::new();
            let result = tauri::async_runtime::block_on(copy_package(
                &mut response(b"prefix"),
                &gate,
                &mut out,
                12,
                0,
                |_, _| gate.cancel(&token),
            ));
            assert!(result.unwrap_err().is::<Cancelled>());
            assert!(gate.finish());
            assert_eq!(out, b"prefix");
        });
        tauri::async_runtime::block_on(worker).unwrap();
    }

    #[test]
    fn interrupted_http_body_resumes_at_verified_range() -> Result<()> {
        use std::{
            io::{BufRead, BufReader},
            net::TcpListener,
        };

        let listener = TcpListener::bind("127.0.0.1:0")?;
        let package = Package {
            v: [0; 3],
            url: format!("http://{}/test", listener.local_addr()?),
            size: 6,
            hash: "bef57ec7f53a6d40beb640a780a639c83bc29ac8a9816f1fc6c5c6dcd93c4721".into(),
        };
        let server = std::thread::spawn(move || -> Result<()> {
            for (expected, reply) in [
                (None, "200 OK\r\nContent-Length: 6\r\nConnection: close\r\n\r\nabc"),
                (Some("bytes=3-"), "206 Partial Content\r\nContent-Length: 3\r\nContent-Range: bytes 3-5/6\r\nConnection: close\r\n\r\ndef"),
            ] {
                let (mut socket, _) = listener.accept()?;
                socket.set_read_timeout(Some(Duration::from_secs(5)))?;
                let mut range = None;
                for line in BufReader::new(&socket).lines() {
                    let line = line?;
                    if line.is_empty() { break; }
                    if let Some(value) = line.to_ascii_lowercase().strip_prefix("range:") {
                        range = Some(value.trim().to_owned());
                    }
                }
                assert_eq!(range.as_deref(), expected);
                write!(socket, "HTTP/1.1 {reply}")?;
            }
            Ok(())
        });
        let gate = Download::default();
        gate.begin();
        let path = std::env::temp_dir().join(Uuid::new_v4().to_string());
        let mut out = fs::File::create_new(&path)?;
        // Use the real request headers. Only this loopback transport permits HTTP.
        let local = reqwest::Client::builder()
            .no_proxy()
            .timeout(Duration::from_secs(5))
            .build()?;
        tauri::async_runtime::block_on(async {
            for final_chunk in [false, true] {
                let pos = out.stream_position()?;
                let req = request(&package, pos)?.build()?;
                let mut src = gate.wait(local.execute(req)).await??;
                let start = response_offset(
                    src.status(),
                    src.headers()
                        .get(CONTENT_RANGE)
                        .map(|h| h.to_str().unwrap()),
                    src.content_length(),
                    pos,
                    package.size,
                )
                .context("invalid range")?;
                assert_eq!(
                    copy_package(&mut src, &gate, &mut out, package.size, start, |_, _| {}).await?,
                    final_chunk
                );
            }
            Ok::<_, anyhow::Error>(())
        })?;
        server.join().unwrap()?;
        assert_eq!(digest(&mut out)?, package.hash);
        drop(out);
        fs::remove_file(path)?;
        Ok(())
    }

    #[test]
    fn bad_full_response_does_not_invalidate_unused_prefix() -> Result<()> {
        let (interrupted, saved) = retry_after_bad_digest(false, b"ab")?;
        assert_eq!(saved.as_deref(), Some(&b"abc"[..]));
        assert!(interrupted);
        let (interrupted, saved) = retry_after_bad_digest(false, b"abcd")?;
        assert!(interrupted);
        assert_eq!(saved.as_deref(), Some(&b"abcd"[..]));
        Ok(())
    }

    #[test]
    fn bad_range_response_invalidates_used_prefix() -> Result<()> {
        let (interrupted, saved) = retry_after_bad_digest(true, b"ab")?;
        assert!(interrupted);
        assert_eq!(saved.as_deref(), Some(&b"ab"[..]));
        Ok(())
    }

    fn retry_after_bad_digest(
        ranged: bool,
        retry: &'static [u8],
    ) -> Result<(bool, Option<Vec<u8>>)> {
        let dir = std::env::temp_dir().join(Uuid::new_v4().to_string());
        fs::create_dir(&dir)?;
        let target = dir.join("launcher.exe");
        let package = Package {
            v: [0; 3],
            url: String::new(),
            size: 6,
            hash: "bef57ec7f53a6d40beb640a780a639c83bc29ac8a9816f1fc6c5c6dcd93c4721".into(),
        };
        let partial = partial_path(&target, &package);
        fs::write(&partial, b"abc")?;
        let temp = dir.join("stage.download");
        let mut file = fs::File::create_new(&temp)?;
        let gate = Download::default();
        gate.begin();
        let mut offsets = Vec::new();
        let result = download_with(
            &package,
            &target,
            &mut file,
            &gate,
            |_| {},
            |_| {},
            |offset| {
                offsets.push(offset);
                Ok(match offsets.len() {
                    1 if ranged => Some((
                        Some(3),
                        tauri::http::Response::builder()
                            .status(206)
                            .header(CONTENT_RANGE, "bytes 3-5/6")
                            .body(&b"bad"[..])?
                            .into(),
                    )),
                    1 => Some((Some(6), response(b"broken"))),
                    // A fresh body declares six bytes but the stream ends early.
                    2 => Some((Some(6), response(retry))),
                    _ => None,
                })
            },
        );
        drop(file);
        let interrupted = result.unwrap_err().is::<Interrupted>();
        if interrupted {
            save_prefix(&temp, &target, &package);
        }
        let saved = fs::read(&partial).ok();
        fs::remove_dir_all(dir)?;
        assert_eq!(offsets, [3, 0, retry.len() as u64, retry.len() as u64]);
        Ok((interrupted, saved))
    }

    #[test]
    fn resume_restarts_only_after_invalid_ranges() {
        let mut resume = Resume::default();
        resume.reject(StatusCode::SERVICE_UNAVAILABLE);
        assert_eq!(resume.offset(400), 400);
        for status in [
            StatusCode::OK,
            StatusCode::RANGE_NOT_SATISFIABLE,
            StatusCode::PARTIAL_CONTENT,
        ] {
            let mut resume = Resume::default();
            resume.reject(status);
            assert_eq!(resume.offset(400), 0);
        }
    }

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
    fn crash_during_resume_keeps_last_saved_bytes() -> Result<()> {
        const WORKER: &str = "HUB_TEST_RESUME_ID";
        let package = Package {
            v: [0; 3],
            url: String::new(),
            size: 6,
            hash: "b".repeat(64),
        };
        let fixture = |id: Uuid| std::env::temp_dir().join(format!("resume-{id}"));
        if let Ok(value) = std::env::var(WORKER) {
            let dir = fixture(Uuid::parse_str(&value)?);
            let gate = Download::default();
            gate.begin();
            let mut out = fs::File::create_new(dir.join("stage.download"))?;
            return download(
                &package,
                &dir.join("launcher.exe"),
                &mut out,
                &gate,
                |event| {
                    assert_eq!(event["bytes"], 3);
                    // Exit before the first network request, without cleanup or unwinding.
                    std::process::exit(91);
                },
            );
        }

        let id = Uuid::new_v4();
        let dir = fixture(id);
        fs::create_dir(&dir)?;
        let partial = partial_path(&dir.join("launcher.exe"), &package);
        fs::write(&partial, b"abc")?;
        let status = std::process::Command::new(std::env::current_exe()?)
            .args([
                "--exact",
                "updates::transfer::tests::crash_during_resume_keeps_last_saved_bytes",
            ])
            .env(WORKER, id.to_string())
            .status()?;
        let saved = fs::read(&partial);
        fs::remove_dir_all(dir)?;
        assert_eq!(status.code(), Some(91));
        assert_eq!(saved?, b"abc");
        Ok(())
    }

    #[test]
    fn resumes_after_disconnect_without_overwriting_other_packages() -> Result<()> {
        let dir = std::env::temp_dir().join(Uuid::new_v4().to_string());
        fs::create_dir(&dir)?;
        let target = dir.join("launcher.exe");
        let p = Package {
            v: [0, 8, 59],
            url: String::new(),
            size: 6,
            hash: "b".repeat(64),
        };
        let other = Package {
            hash: "a".repeat(64),
            ..p.clone()
        };
        let temp = dir.join("download");
        let mut f = fs::File::create_new(&temp)?;
        let gate = Download::default();
        gate.begin();
        assert!(!tauri::async_runtime::block_on(copy_package(
            &mut response(b"abc"),
            &gate,
            &mut f,
            6,
            0,
            |_, _| {}
        ))?);
        drop(f);
        save_prefix(&temp, &target, &p);
        // A server can ignore Range and disconnect earlier on the retry.
        fs::write(&temp, b"ab")?;
        save_prefix(&temp, &target, &p);
        assert_eq!(fs::read(partial_path(&target, &p))?, b"abc");
        fs::write(&temp, b"abcd")?;
        save_prefix(&temp, &target, &p);
        let mut f = fs::File::create_new(&temp)?;
        assert_eq!(
            read_prefix(&partial_path(&target, &other), &mut f, p.size)?,
            0
        );
        let offset = read_prefix(&partial_path(&target, &p), &mut f, p.size)?;
        assert_eq!(offset, 4);
        assert!(tauri::async_runtime::block_on(copy_package(
            &mut response(b"ef"),
            &gate,
            &mut f,
            6,
            offset,
            |n, _| assert_eq!(n, 6)
        ))?);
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
        let id = handle.begin().to_string();
        handle.cancel(&id);
        let result = tauri::async_runtime::block_on(copy_package(
            &mut response(b"abc"),
            &handle,
            &mut dest,
            3,
            0,
            |_, _| {},
        ));
        assert!(result.unwrap_err().is::<Cancelled>() && dest.is_empty());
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
        let copy = |size| {
            let gate = Download::default();
            gate.begin();
            tauri::async_runtime::block_on(copy_package(
                &mut response(b"abc"),
                &gate,
                &mut Vec::new(),
                size,
                0,
                |_, _| {},
            ))
        };
        assert!(copy(2).is_err());
        assert!(copy(3).unwrap());
        assert!(!copy(4).unwrap());
    }
}
