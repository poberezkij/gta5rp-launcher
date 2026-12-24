mod covers;
mod servers;

pub use covers::cover;
pub use servers::{save_servers, saved_servers};

use crate::{client, folder, preview, State};
use anyhow::{ensure, Result};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::io::{BufReader, Read, Write};
use std::{
    collections::{BTreeMap, HashMap},
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
};
const MB: u64 = 1024 * 1024;
static WRITER: Mutex<()> = Mutex::new(());
static PREVIEW_HTTP_BYTES: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
fn root() -> PathBuf {
    folder().join(if preview() { "PreviewCache" } else { "Cache" })
}
pub(super) fn bounded(source: impl Read, max: u64) -> Result<Vec<u8>> {
    bounded_with_size(source, max, None)
}

pub(super) fn bounded_with_size(source: impl Read, max: u64, size: Option<u64>) -> Result<Vec<u8>> {
    let mut bytes = Vec::new();
    if let Some(size) = size {
        ensure!(size <= max, "Слишком большой ответ");
        // Leave room to probe for EOF without doubling a full allocation.
        bytes.try_reserve_exact(usize::try_from(size.saturating_add(1))?)?;
    }
    // A missing or understated Content-Length never disables the actual cap.
    source.take(max.saturating_add(1)).read_to_end(&mut bytes)?;
    ensure!(bytes.len() as u64 <= max, "Слишком большой ответ");
    Ok(bytes)
}

// Count completed HTTP bodies only. Disk cache hits, URLs and individual
// requests never enter the preview report.
pub(super) fn http_body(response: reqwest::blocking::Response, limit: u64) -> Result<Vec<u8>> {
    let size = response.content_length();
    let bytes = bounded_with_size(response, limit, size)?;
    if preview() {
        PREVIEW_HTTP_BYTES.fetch_add(bytes.len() as u64, std::sync::atomic::Ordering::Relaxed);
    }
    Ok(bytes)
}

pub(super) fn preview_http_bytes() -> u64 {
    PREVIEW_HTTP_BYTES.load(std::sync::atomic::Ordering::Relaxed)
}

pub fn text(url: &str) -> Result<String> {
    let response = client().get(url).send()?.error_for_status()?;
    Ok(String::from_utf8(http_body(response, 12 * MB)?)?)
}

// Stop at the cache budget while encoding, before allocating an oversized copy.
struct LimitedBuffer {
    data: Vec<u8>,
    limit: usize,
}

impl Write for LimitedBuffer {
    fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
        if buf.len() > self.limit - self.data.len() {
            return Err(std::io::Error::other("Превышен размер кэша"));
        }
        self.data.extend_from_slice(buf);
        Ok(buf.len())
    }
    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

pub(super) fn encode(data: &impl serde::Serialize, limit: usize) -> Option<Vec<u8>> {
    let mut output = LimitedBuffer {
        data: Vec::new(),
        limit,
    };
    serde_json::to_writer(&mut output, data).ok()?;
    Some(output.data)
}

fn same_content(source: &mut impl Read, bytes: &[u8]) -> bool {
    let mut buffer = [0; 8192];
    for chunk in bytes.chunks(buffer.len()) {
        let part = &mut buffer[..chunk.len()];
        if source.read_exact(part).is_err() || part != chunk {
            return false;
        }
    }
    matches!(source.read(&mut buffer[..1]), Ok(0))
}

fn put(path: &Path, bytes: &[u8]) -> Result<()> {
    write_if_changed(path, bytes).map(|_| ())
}

fn write_if_changed(path: &Path, bytes: &[u8]) -> Result<bool> {
    let _guard = WRITER.lock().unwrap();
    fs::create_dir_all(root())?;
    if fs::metadata(path).is_ok_and(|m| m.len() == bytes.len() as u64)
        && fs::File::open(path).is_ok_and(|mut file| same_content(&mut file, bytes))
    {
        return Ok(false);
    }
    let tmp = path.with_extension(format!("{}.tmp", std::process::id()));
    let result = fs::write(&tmp, bytes).and_then(|_| fs::rename(&tmp, path));
    if result.is_err() {
        let _ = fs::remove_file(tmp);
    }
    result?;
    Ok(true)
}

fn feed_bytes(rows: &[Value], data: &Value, links: &HashMap<String, String>) -> Option<Vec<u8>> {
    // Random hash order used to make unchanged catalogs look different on each write.
    let urls: BTreeMap<_, _> = rows
        .iter()
        .filter_map(|row| {
            let id = row["id"].as_str()?;
            Some((id, links.get(id)?))
        })
        .collect();
    encode(&(data, urls), 8 * MB as usize)
}

pub fn save(key: &str, data: &Value, state: &State) -> bool {
    let Some(rows) = data[key].as_array().filter(|v| !v.is_empty()) else {
        return false;
    };
    let bytes = feed_bytes(rows, data, &state.links.lock().unwrap());
    bytes.is_some_and(|bytes| put(&root().join(format!("{key}.json")), &bytes).is_ok())
}
fn valid_link(id: &str, url: &str) -> bool {
    (id.strip_prefix("article")
        .is_some_and(|s| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit()))
        && url
            .strip_prefix("https://gta5rp.com/news/")
            .is_some_and(|s| {
                !s.is_empty()
                    && s.bytes()
                        .all(|c| c.is_ascii_alphanumeric() || b"_-".contains(&c))
            }))
        || (id.starts_with("p-")
            && id.len() == 26
            && id[2..].bytes().all(|c| c.is_ascii_hexdigit())
            && url == format!("https://wiki.gta5rp.com/dev-blog#{id}"))
}
pub fn load(key: &str, state: &State) -> Option<Value> {
    read_feed(key, state, true)
}

pub(super) fn read_feed(key: &str, state: &State, fallback: bool) -> Option<Value> {
    let file = fs::File::open(root().join(format!("{key}.json"))).ok()?;
    let meta = file.metadata().ok()?;
    if meta.len() > 8 * MB {
        return None;
    }
    let (mut data, urls): (Value, HashMap<String, String>) =
        serde_json::from_reader(BufReader::new(file.take(8 * MB + 1))).ok()?;
    let rows = data[key].as_array_mut()?;
    if rows.is_empty()
        || !rows.iter().all(|r| {
            r["id"]
                .as_str()
                .is_some_and(|id| urls.get(id).is_some_and(|url| valid_link(id, url)))
                && r["title"].is_string()
                && r["date"].is_string()
                && if key == "patches" {
                    r["lines"]
                        .as_array()
                        .is_some_and(|v| v.iter().all(Value::is_string))
                } else {
                    r.get("lines").is_none()
                }
        })
    {
        return None;
    }
    if fallback && key == "project" {
        for row in rows.iter_mut().take(4) {
            let url = urls.get(row["id"].as_str()?)?;
            row["video"] = json!(saved_article(url).and_then(|story| story.video));
        }
    }
    let mut links = state.links.lock().unwrap();
    for (id, url) in urls {
        if valid_link(&id, &url) {
            links.entry(id).or_insert(url);
        }
    }
    drop(links);
    let mut result = Value::Object(serde_json::Map::new());
    result[key] = data[key].take();
    if fallback {
        let modified = meta.modified().ok()?;
        let stamp = time::OffsetDateTime::from(modified)
            .format(&time::format_description::well_known::Rfc3339)
            .ok()?;
        result["cached"] = Value::String(stamp);
    }
    Some(result)
}

pub(crate) const MAX_ARTICLE_LINES: usize = 2048;
pub(crate) const MAX_ARTICLE_BYTES: usize = 128 * 1024;
pub(crate) const MAX_ARTICLE_VIDEOS: usize = 32;
// Allow JSON escaping, array framing and video IDs in addition to the UTF-8 text.
const ARTICLE_LIMIT: u64 = (2 * MAX_ARTICLE_BYTES + 16 * 1024) as u64;
fn article_file(url: &str) -> PathBuf {
    root().join(format!("{:x}.article", Sha256::digest(url.as_bytes())))
}
pub fn save_article(url: &str, article: &SavedArticle) {
    if let Some(bytes) = encode(article, ARTICLE_LIMIT as usize) {
        if matches!(write_if_changed(&article_file(url), &bytes), Ok(true)) {
            prune(&root(), "article", 4 * MB);
        }
    }
}
#[derive(serde::Serialize, serde::Deserialize)]
pub struct SavedArticle {
    pub lines: Vec<String>,
    pub video: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub more_videos: Vec<String>,
    pub truncated: Option<bool>,
}
fn valid_video(id: &str) -> bool {
    id.len() == 11
        && id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"_-".contains(&c))
}
fn decode_article(file: impl Read) -> Option<SavedArticle> {
    let bytes = bounded(file, ARTICLE_LIMIT).ok()?;
    // Older versions saved the lines as a plain array.
    let mut story: SavedArticle = serde_json::from_slice(&bytes)
        .or_else(|_| {
            serde_json::from_slice(&bytes).map(|lines| SavedArticle {
                lines,
                video: None,
                more_videos: Vec::new(),
                truncated: None,
            })
        })
        .ok()?;
    story.video = story.video.filter(|id| valid_video(id));
    if story.lines.len() > MAX_ARTICLE_LINES
        || story.lines.iter().map(String::len).sum::<usize>() > MAX_ARTICLE_BYTES
        || story.more_videos.len() >= MAX_ARTICLE_VIDEOS
        || (!story.more_videos.is_empty() && story.video.is_none())
        || !story.more_videos.iter().all(|id| valid_video(id))
    {
        return None;
    }
    (!story.lines.is_empty() || story.video.is_some()).then_some(story)
}
pub fn saved_article(url: &str) -> Option<SavedArticle> {
    decode_article(fs::File::open(article_file(url)).ok()?)
}
fn cache_file(path: &Path, extension: &str) -> bool {
    path.extension().is_some_and(|ext| ext == extension)
        && path
            .file_stem()
            .and_then(|x| x.to_str())
            .is_some_and(|id| id.len() == 64 && id.bytes().all(|c| c.is_ascii_hexdigit()))
}
fn prune(dir: &Path, extension: &str, limit: u64) {
    let mut files: Vec<_> = fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|f| {
            let path = f.path();
            if !cache_file(&path, extension) || !f.file_type().ok()?.is_file() {
                return None;
            }
            let meta = f.metadata().ok()?;
            Some((meta.modified().ok()?, meta.len(), path))
        })
        .collect();
    files.sort_unstable_by_key(|x| std::cmp::Reverse(x.0));
    let mut total = 0;
    for (_, size, path) in files {
        total += size;
        if total > limit {
            let _ = fs::remove_file(path);
        }
    }
}
pub fn manage(clear: bool) -> Result<u64> {
    if clear {
        covers::clear_misses();
    }
    let _guard = WRITER.lock().unwrap();
    let mut size = 0;
    if !root().exists() {
        return Ok(0);
    }
    ensure!(!root().symlink_metadata()?.file_type().is_symlink());
    for file in fs::read_dir(root())? {
        let file = file?;
        if !file.file_type()?.is_file() {
            continue;
        }
        let path = file.path();
        let name = file.file_name();
        let name = name.to_string_lossy();
        if matches!(name.as_ref(), "patches.json" | "project.json")
            || cache_file(&path, "img")
            || cache_file(&path, "article")
        {
            if clear {
                fs::remove_file(path)?
            } else {
                size += file.metadata()?.len()
            }
        }
    }
    Ok(size)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn http_measurement_keeps_the_response_limit_and_ignores_normal_runs() {
        let reply =
            || reqwest::blocking::Response::from(tauri::http::Response::new(b"abc".to_vec()));
        assert_eq!(http_body(reply(), 3).unwrap(), b"abc");
        assert!(http_body(reply(), 2).is_err());
        assert_eq!(preview_http_bytes(), 0);
    }
    #[test]
    fn encoding_limits_are_in_bytes_and_no_partial_json_is_saved() {
        let data = json!({"title":"Новость"});
        let expected = serde_json::to_vec(&data).unwrap();
        assert_eq!(encode(&data, expected.len()).unwrap(), expected);
        assert!(encode(&data, expected.len() - 1).is_none());
    }

    #[test]
    fn file_comparison_handles_shorter_longer_and_changed_tails() {
        let bytes = vec![3; 16_400];
        assert!(same_content(&mut bytes.as_slice(), &bytes));
        assert!(!same_content(&mut &bytes[1..], &bytes));
        assert!(!same_content(&mut bytes.as_slice(), &bytes[1..]));
        let mut other = bytes.clone();
        other[16_399] = 4;
        assert!(!same_content(&mut other.as_slice(), &bytes));
    }

    #[test]
    fn feed_serialization_preserves_order_and_uses_stable_link_keys() {
        let data = json!({"project":[{"id":"article8"},{"id":"article1"}]});
        let rows = data["project"].as_array().unwrap();
        let links = HashMap::from([
            (
                "article8".to_owned(),
                "https://gta5rp.com/news/b".to_owned(),
            ),
            (
                "article1".to_owned(),
                "https://gta5rp.com/news/a".to_owned(),
            ),
        ]);
        let bytes = feed_bytes(rows, &data, &links).unwrap();
        let (stored, urls): (Value, HashMap<String, String>) =
            serde_json::from_slice(&bytes).unwrap();
        assert_eq!(stored, data);
        assert_eq!(urls, links);
        assert_eq!(feed_bytes(rows, &data, &urls).unwrap(), bytes);
    }

    #[test]
    fn size_hint_is_checked_before_read_and_cannot_bypass_the_limit() {
        let mut source = &b"abc"[..];
        assert!(bounded_with_size(&mut source, 3, Some(u64::MAX)).is_err());
        assert_eq!(source, b"abc");
        assert!(bounded_with_size(source, 2, Some(1)).is_err());
        assert!(bounded_with_size(source, 2, None).is_err());
        assert_eq!(bounded_with_size(source, 3, Some(3)).unwrap(), source);
    }
    #[test]
    fn limits() {
        assert!(bounded(&b"abc"[..], 2).is_err());
        assert!(bounded(&b"abc"[..], 3).is_ok())
    }
    #[test]
    fn article_cache_preserves_long_stories_and_validates_additional_videos() {
        let mut article = SavedArticle {
            lines: vec!["Заголовок".into(); 500],
            video: Some("0gOSGfqpLfU".into()),
            more_videos: vec!["123456789_-".into()],
            truncated: Some(true),
        };
        let round_trip = |story: &SavedArticle| {
            let bytes = encode(story, ARTICLE_LIMIT as usize).unwrap();
            decode_article(bytes.as_slice())
        };
        let saved = round_trip(&article).unwrap();
        assert_eq!(saved.lines.len(), 500);
        assert_eq!(saved.more_videos, article.more_videos);
        assert_eq!(saved.truncated, Some(true));
        article.more_videos.push("not an ID".into());
        assert!(round_trip(&article).is_none());
        article.more_videos.clear();
        article.lines = vec!["x".repeat(MAX_ARTICLE_BYTES + 1)];
        assert!(round_trip(&article).is_none());
    }

    #[test]
    fn cached_story_is_plain_text_and_bounded() {
        let bytes = br#"["A","B"]"#;
        assert_eq!(decode_article(&bytes[..]).unwrap().lines, vec!["A", "B"]);
        let video = br#"{"lines":[],"video":"0gOSGfqpLfU"}"#;
        assert_eq!(
            decode_article(&video[..]).unwrap().video.as_deref(),
            Some("0gOSGfqpLfU")
        );
        for invalid in ["[]", "[null]", r#"{"video":"abc"}"#] {
            assert!(decode_article(invalid.as_bytes()).is_none());
        }
        let oversized = format!(r#"["{}"]"#, "x".repeat(ARTICLE_LIMIT as usize));
        assert!(decode_article(oversized.as_bytes()).is_none());
        assert!(!cache_file(Path::new("other.article"), "article"));
        assert!(cache_file(
            Path::new(&format!("{}.article", "a".repeat(64))),
            "article"
        ));
    }
    #[test]
    fn article_links() {
        assert!(valid_link("article12", "https://gta5rp.com/news/test-1"));
        assert!(!valid_link("server1", "https://gta5rp.com/news/test"));
    }
}
