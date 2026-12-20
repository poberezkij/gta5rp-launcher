//! Allowed cover URLs and the bounded image cache.
use super::{bounded_with_size, prune, root, valid_video, write_if_changed, MB};
use crate::client;
use anyhow::{ensure, Result};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    fs,
    sync::{Arc, LazyLock, Mutex, OnceLock, Weak},
    time::{Duration, Instant, SystemTime},
};

type Load = OnceLock<Option<Vec<u8>>>;
type Flights = Mutex<HashMap<String, Weak<Load>>>;
static ACTIVE: LazyLock<Flights> = LazyLock::new(Default::default);

// A missing YouTube quality can be requested again on every page change.
// Remember only the failed source's digest, never an image or a network error.
const MAX_MISSES: usize = 64;
const RETRY_AFTER: Duration = Duration::from_secs(90);
type Misses = HashMap<[u8; 32], Instant>;
static MISSING: LazyLock<Mutex<Misses>> = LazyLock::new(Default::default);

fn remember_missing(misses: &mut Misses, key: [u8; 32], status: u16, now: Instant) {
    if !matches!(status, 404 | 410) {
        return;
    }
    misses.retain(|_, expiry| *expiry > now);
    if misses.len() < MAX_MISSES {
        misses.insert(key, now + RETRY_AFTER);
    }
}
pub(super) fn clear_misses() {
    if let Ok(mut misses) = MISSING.lock() {
        misses.clear();
    }
}

// A thumbnail and its article may ask for the same URL concurrently. Share one
// bounded read without holding the registry lock during disk or network I/O.
// Weak slots keep neither the image nor a failed result alive after the last reader.
fn reserve(active: &Flights, url: &str) -> Option<Arc<Load>> {
    let mut entries = active.lock().ok()?;
    if let Some(slot) = entries.get(url).and_then(Weak::upgrade) {
        return (Arc::strong_count(&slot) <= 4).then_some(slot);
    }
    entries.retain(|_, slot| slot.strong_count() > 0);
    if entries.len() >= 6 {
        return None;
    }
    let slot = Arc::new(OnceLock::new());
    entries.insert(url.to_owned(), Arc::downgrade(&slot));
    Some(slot)
}

fn shared_picture(slot: Arc<Load>, fetch: impl FnOnce() -> Option<Vec<u8>>) -> Option<Vec<u8>> {
    slot.get_or_init(fetch);
    match Arc::try_unwrap(slot) {
        Ok(load) => load.into_inner().flatten(),
        Err(shared) => shared.get()?.clone(),
    }
}

fn image_mime(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(&[255, 216, 255]) {
        Some("image/jpeg")
    } else if bytes.starts_with(b"\x89PNG") {
        Some("image/png")
    } else if bytes.get(8..12) == Some(b"WEBP") {
        Some("image/webp")
    } else if bytes.get(4..12) == Some(b"ftypavif") {
        Some("image/avif")
    } else {
        None
    }
}

fn valid_image(url: &str) -> bool {
    if let Some(path) = url.strip_prefix("https://i.ytimg.com/vi/") {
        return path.split_once('/').is_some_and(|(id, size)| {
            valid_video(id)
                && matches!(
                    size,
                    "maxresdefault.jpg" | "sddefault.jpg" | "mqdefault.jpg"
                )
        });
    }
    url.starts_with("https://storage.gta5rp.com/images/news/")
        && url.len() < 1024
        && reqwest::Url::parse(url).is_ok_and(|u| u.path().starts_with("/images/news/"))
}

fn cached_image(file: impl std::io::Read, size: Option<u64>) -> Option<Vec<u8>> {
    bounded_with_size(file, 5 * MB, size)
        .ok()
        .filter(|bytes| image_mime(bytes).is_some())
}

const PICTURE_AGE: Duration = Duration::from_secs(24 * 60 * 60);

fn read_through(
    path: &std::path::Path,
    now: SystemTime,
    refresh: impl FnOnce() -> Result<Vec<u8>>,
) -> Result<Vec<u8>> {
    let read = || {
        let file = fs::File::open(path).ok()?;
        let size = file.metadata().ok()?.len();
        cached_image(file, Some(size))
    };
    let fresh = fs::metadata(path)
        .and_then(|meta| meta.modified())
        .ok()
        .and_then(|modified| now.duration_since(modified).ok())
        .is_some_and(|age| age < PICTURE_AGE);
    if fresh {
        if let Some(bytes) = read() {
            return Ok(bytes);
        }
    }
    // A successful network read needs no second copy of the previous picture.
    refresh().or_else(|error| read().ok_or(error))
}

fn picture(url: &str) -> Result<Vec<u8>> {
    let digest = Sha256::digest(url.as_bytes());
    let file = root().join(format!("{digest:x}.img"));
    read_through(&file, SystemTime::now(), || {
        let bytes = fetch_picture(url, digest.into())?;
        match write_if_changed(&file, &bytes) {
            Ok(true) => prune(&root(), "img", 32 * MB),
            Ok(false) => {
                if let Ok(existing) = fs::OpenOptions::new().write(true).open(&file) {
                    let _ = existing.set_modified(SystemTime::now());
                }
            }
            Err(_) => {}
        }
        Ok(bytes)
    })
}

fn fetch_picture(url: &str, key: [u8; 32]) -> Result<Vec<u8>> {
    ensure!(!MISSING.lock().is_ok_and(|misses| misses
        .get(&key)
        .is_some_and(|expiry| *expiry > Instant::now())));
    let res = client().get(url).send()?;
    ensure!(valid_image(res.url().as_str()));
    if let Err(error) = res.error_for_status_ref() {
        if let Ok(mut misses) = MISSING.lock() {
            remember_missing(&mut misses, key, res.status().as_u16(), Instant::now());
        }
        return Err(error.into());
    }
    let size = res.content_length();
    let bytes = bounded_with_size(res, 5 * MB, size)?;
    ensure!(image_mime(&bytes).is_some());
    Ok(bytes)
}
fn response(
    query: &str,
    load: impl FnOnce(&str) -> Result<Vec<u8>>,
) -> Option<tauri::http::Response<Vec<u8>>> {
    if query.len() > 3072 {
        return None;
    }
    let parsed = reqwest::Url::parse(&format!("https://covers.localhost/?{query}")).ok()?;
    let (_, url) = parsed.query_pairs().find(|(k, _)| k == "src")?;
    if !valid_image(&url) {
        return None;
    }
    let slot = reserve(&ACTIVE, &url)?;
    let bytes = shared_picture(slot, || load(&url).ok())?;
    let mime = image_mime(&bytes)?;
    tauri::http::Response::builder()
        .header("Content-Type", mime)
        .header("Cache-Control", "private, max-age=3600")
        .header("X-Content-Type-Options", "nosniff")
        .body(bytes)
        .ok()
}
pub fn cover(query: &str) -> tauri::http::Response<Vec<u8>> {
    response(query, picture).unwrap_or_else(|| {
        tauri::http::Response::builder()
            .status(404)
            .header("Cache-Control", "no-store")
            .body(Vec::new())
            .unwrap()
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn expired_picture_is_rechecked_and_only_a_valid_copy_survives_offline() {
        let path = std::env::temp_dir().join(format!("{}.img", uuid::Uuid::new_v4()));
        let old = [255, 216, 255, 1];
        let new = [255, 216, 255, 2];
        fs::write(&path, old).unwrap();
        let changed = fs::metadata(&path).unwrap().modified().unwrap();
        let expired = changed + PICTURE_AGE;
        let offline = || anyhow::bail!("offline");
        assert_eq!(
            read_through(&path, changed, || panic!("fresh")).unwrap(),
            old
        );
        assert_eq!(
            read_through(&path, expired, || Ok(new.into())).unwrap(),
            new
        );
        assert_eq!(read_through(&path, expired, offline).unwrap(), old);
        assert_eq!(
            read_through(&path, changed - Duration::from_secs(10), || Ok(new.into())).unwrap(),
            new
        );
        fs::write(&path, b"broken").unwrap();
        assert!(read_through(&path, expired, offline).is_err());
        fs::remove_file(&path).unwrap();
        assert!(read_through(&path, changed, offline).is_err());
    }

    #[test]
    fn concurrent_readers_share_bytes_and_retry_after_failure() {
        let active = Flights::default();
        let first = reserve(&active, "cover").unwrap();
        let second = reserve(&active, "cover").unwrap();
        assert_eq!(shared_picture(first, || Some(vec![1, 2])), Some(vec![1, 2]));
        assert_eq!(
            shared_picture(second, || panic!("duplicate fetch")),
            Some(vec![1, 2])
        );
        let first = reserve(&active, "cover").unwrap();
        let second = reserve(&active, "cover").unwrap();
        assert_eq!(shared_picture(first, || None), None);
        assert_eq!(shared_picture(second, || panic!("duplicate retry")), None);
        let retry = reserve(&active, "cover").unwrap();
        assert_eq!(shared_picture(retry, || Some(vec![3])), Some(vec![3]));
    }

    #[test]
    fn active_image_reads_and_waiters_are_bounded() {
        let active = Flights::default();
        let mut slots: Vec<_> = (0..6)
            .map(|id| reserve(&active, &id.to_string()).unwrap())
            .collect();
        assert!(reserve(&active, "busy").is_none());
        let readers: Vec<_> = (0..3).map(|_| reserve(&active, "0").unwrap()).collect();
        assert!(reserve(&active, "0").is_none());
        drop(readers);
        slots.pop();
        assert!(reserve(&active, "busy").is_some());
    }

    #[test]
    fn only_supported_images_get_a_content_type() {
        assert_eq!(image_mime(&[255, 216, 255]), Some("image/jpeg"));
        assert_eq!(image_mime(b"\x89PNG"), Some("image/png"));
        assert_eq!(image_mime(b"RIFF....WEBP"), Some("image/webp"));
        assert_eq!(image_mime(b"....ftypavif"), Some("image/avif"));
        for invalid in [b"".as_slice(), b"broken", b"<html>not an image</html>"] {
            assert_eq!(image_mime(invalid), None);
            assert_eq!(cached_image(invalid, None), None);
        }
        let png = b"\x89PNG\r\n\x1a\n".as_slice();
        assert_eq!(
            cached_image(png, Some(png.len() as u64)).as_deref(),
            Some(png)
        );
        let too_large = std::io::Read::chain(png, std::io::repeat(0));
        assert_eq!(cached_image(too_large, None), None);
    }

    #[test]
    fn news_covers_request_only_the_original_source() {
        for file in ["173e4645f911fc28d95f.jpg", "625fd87815f9a65c1404.jpg"] {
            let url = format!("https://storage.gta5rp.com/images/news/{file}");
            let query = format!("src={url}");
            let result = response(&query, |source| {
                assert_eq!(source, url);
                Ok(vec![255, 216, 255])
            });
            assert_eq!(result.unwrap().headers()["Content-Type"], "image/jpeg");
            assert!(response(&query, |_| anyhow::bail!("offline")).is_none());
        }
        assert!(response("src=https://example.org/archive.webp", |_| {
            panic!("unexpected external request")
        })
        .is_none());
    }

    #[test]
    fn missing_sources_expire_without_hiding_network_errors_or_other_sizes() {
        let mut misses = Misses::new();
        let now = Instant::now();
        for status in [200, 403, 429, 500, 503] {
            remember_missing(&mut misses, [0; 32], status, now);
        }
        assert!(misses.is_empty());
        remember_missing(&mut misses, [1; 32], 404, now);
        assert!(misses[&[1; 32]] > now);
        assert!(!misses.contains_key(&[2; 32]));
        for i in 2..100 {
            remember_missing(&mut misses, [i; 32], 410, now);
        }
        assert_eq!(misses.len(), MAX_MISSES);
        remember_missing(&mut misses, [0; 32], 410, now + RETRY_AFTER);
        assert_eq!(misses.len(), 1);
        assert!(!misses.contains_key(&[1; 32]));
    }

    #[test]
    fn accepted_cover_urls() {
        assert!(valid_image(
            "https://i.ytimg.com/vi/0gOSGfqpLfU/maxresdefault.jpg"
        ));
        assert!(!valid_image("https://i.ytimg.com/vi/0gOSGfqpLfU/other.jpg"));
        assert!(!valid_image("https://i.ytimg.com/vi/../maxresdefault.jpg"));
        assert!(!valid_image(
            "https://i.ytimg.com.other.test/vi/0gOSGfqpLfU/maxresdefault.jpg"
        ));
        assert!(!valid_image(
            "https://storage.gta5rp.com/images/news/../../admin"
        ));
        assert!(!valid_image("https://example.com/images/news/test"));
    }
}
