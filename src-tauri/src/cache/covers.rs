//! Allowed cover URLs, fallback sources and the bounded image cache.
use super::{bounded_with_size, prune, put, root, valid_video, MB};
use crate::client;
use anyhow::{ensure, Result};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    fs,
    sync::{Arc, LazyLock, Mutex, OnceLock, Weak},
    time::{Duration, Instant},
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
// The portal has only square game images for these two stories. Use the
// published landscape copies while those exact originals are in the feed.
// Neither the webview nor the portal can supply an arbitrary archive URL.
const WIDE_COVERS: [(&str, &str); 2] = [
    (
        "https://storage.gta5rp.com/images/news/173e4645f911fc28d95f.jpg",
        "https://raw.githubusercontent.com/poberezkij/gta5rp-launcher/8a67c536061ec5e2e395a2832753b7dd7f988a0f/ui/media/organizations-135.webp",
    ),
    (
        "https://storage.gta5rp.com/images/news/625fd87815f9a65c1404.jpg",
        "https://raw.githubusercontent.com/poberezkij/gta5rp-launcher/8a67c536061ec5e2e395a2832753b7dd7f988a0f/ui/media/vice-city-138.webp",
    ),
];

fn picture_from(url: &str, mut load: impl FnMut(&str, bool) -> Result<Vec<u8>>) -> Result<Vec<u8>> {
    ensure!(valid_image(url));
    if let Some((_, wide)) = WIDE_COVERS.iter().find(|(source, _)| *source == url) {
        if let Ok(bytes) = load(wide, true) {
            return Ok(bytes);
        }
    }
    load(url, false)
}

fn cached_image(file: impl std::io::Read, size: Option<u64>) -> Option<Vec<u8>> {
    bounded_with_size(file, 5 * MB, size)
        .ok()
        .filter(|bytes| image_mime(bytes).is_some())
}

fn picture(url: &str, archive: bool) -> Result<Vec<u8>> {
    let digest = Sha256::digest(url.as_bytes());
    let file = root().join(format!("{digest:x}.img"));
    if let Some(bytes) = fs::File::open(&file).ok().and_then(|f| {
        let size = f.metadata().ok().map(|m| m.len());
        cached_image(f, size)
    }) {
        return Ok(bytes);
    }
    let key: [u8; 32] = digest.into();
    ensure!(!MISSING.lock().is_ok_and(|misses| misses
        .get(&key)
        .is_some_and(|expiry| *expiry > Instant::now())));
    let mut request = client().get(url);
    if archive {
        request = request.timeout(Duration::from_secs(6));
    }
    let res = request.send()?;
    if archive {
        ensure!(res.url().as_str() == url);
    } else {
        ensure!(valid_image(res.url().as_str()));
    }
    if let Err(error) = res.error_for_status_ref() {
        if let Ok(mut misses) = MISSING.lock() {
            remember_missing(&mut misses, key, res.status().as_u16(), Instant::now());
        }
        return Err(error.into());
    }
    let size = res.content_length();
    let bytes = bounded_with_size(res, 5 * MB, size)?;
    ensure!(image_mime(&bytes).is_some());
    if put(&file, &bytes).is_ok() {
        prune(&root(), "img", 32 * MB);
    }
    Ok(bytes)
}
fn response(query: &str) -> Option<tauri::http::Response<Vec<u8>>> {
    if query.len() > 3072 {
        return None;
    }
    let parsed = reqwest::Url::parse(&format!("https://covers.localhost/?{query}")).ok()?;
    let (_, url) = parsed.query_pairs().find(|(k, _)| k == "src")?;
    if !valid_image(&url) {
        return None;
    }
    let slot = reserve(&ACTIVE, &url)?;
    let bytes = shared_picture(slot, || picture_from(&url, picture).ok())?;
    let mime = image_mime(&bytes)?;
    tauri::http::Response::builder()
        .header("Content-Type", mime)
        .header("Cache-Control", "private, max-age=3600")
        .header("X-Content-Type-Options", "nosniff")
        .body(bytes)
        .ok()
}
pub fn cover(query: &str) -> tauri::http::Response<Vec<u8>> {
    response(query).unwrap_or_else(|| {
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
    fn archived_covers_fall_back_to_the_portal_and_never_accept_external_input() -> Result<()> {
        for (original, wide) in WIDE_COVERS {
            let mut attempts = Vec::new();
            let bytes = picture_from(original, |url, archive| {
                attempts.push(url.to_owned());
                ensure!(!archive, "archive offline");
                Ok(vec![1])
            })?;
            assert_eq!(attempts, [wide, original]);
            assert_eq!(bytes, [1]);
            assert_eq!(
                picture_from(original, |url, archive| {
                    assert!(archive && url == wide);
                    Ok(vec![2])
                })?,
                [2]
            );
            assert!(picture_from(wide, |_, _| panic!("untrusted request")).is_err());
            picture_from(&format!("{original}?changed"), |_, archive| {
                assert!(!archive);
                Ok(vec![])
            })?;
        }
        Ok(())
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
