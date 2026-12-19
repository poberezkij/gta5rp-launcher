//! Allowed cover URLs, fallback sources and the bounded image cache.
use super::{bounded, prune, put, root, valid_video, MB};
use crate::client;
use anyhow::{ensure, Result};
use sha2::{Digest, Sha256};
use std::{
    fs,
    sync::{LazyLock, Mutex},
};

static ACTIVE: LazyLock<Mutex<std::collections::HashSet<String>>> = LazyLock::new(Default::default);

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

fn cached_image(file: impl std::io::Read) -> Option<Vec<u8>> {
    bounded(file, 5 * MB)
        .ok()
        .filter(|bytes| image_mime(bytes).is_some())
}

fn picture(url: &str, archive: bool) -> Result<Vec<u8>> {
    let file = root().join(format!("{:x}.img", Sha256::digest(url.as_bytes())));
    if let Some(bytes) = fs::File::open(&file).ok().and_then(cached_image) {
        return Ok(bytes);
    }
    let mut request = client().get(url);
    if archive {
        request = request.timeout(std::time::Duration::from_secs(6));
    }
    let res = request.send()?.error_for_status()?;
    if archive {
        ensure!(res.url().as_str() == url);
    } else {
        ensure!(valid_image(res.url().as_str()));
    }
    let bytes = bounded(res, 5 * MB)?;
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
    {
        let mut active = ACTIVE.lock().unwrap();
        if active.len() >= 6 || !active.insert(url.to_string()) {
            return None;
        }
    }
    let result = picture_from(&url, picture);
    ACTIVE.lock().unwrap().remove(url.as_ref());
    let bytes = result.ok()?;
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
            .body(Vec::new())
            .unwrap()
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_supported_images_get_a_content_type() {
        assert_eq!(image_mime(&[255, 216, 255]), Some("image/jpeg"));
        assert_eq!(image_mime(b"\x89PNG"), Some("image/png"));
        assert_eq!(image_mime(b"RIFF....WEBP"), Some("image/webp"));
        assert_eq!(image_mime(b"....ftypavif"), Some("image/avif"));
        for invalid in [b"".as_slice(), b"broken", b"<html>not an image</html>"] {
            assert_eq!(image_mime(invalid), None);
            assert_eq!(cached_image(invalid), None);
        }
        let png = b"\x89PNG\r\n\x1a\n".as_slice();
        assert_eq!(cached_image(png).as_deref(), Some(png));
        let too_large = std::io::Read::chain(png, std::io::repeat(0));
        assert_eq!(cached_image(too_large), None);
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
