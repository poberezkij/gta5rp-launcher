use crate::{client, folder, preview, State};
use anyhow::{ensure, Result};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::io::Read;
use std::sync::LazyLock;
use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
};
const MB: u64 = 1024 * 1024;
static WRITER: Mutex<()> = Mutex::new(());
static ACTIVE: LazyLock<Mutex<std::collections::HashSet<String>>> = LazyLock::new(Default::default);
fn root() -> PathBuf {
    folder().join(if preview() { "PreviewCache" } else { "Cache" })
}
pub(super) fn bounded(source: impl Read, max: u64) -> Result<Vec<u8>> {
    let mut bytes = Vec::new();
    source.take(max + 1).read_to_end(&mut bytes)?;
    ensure!(bytes.len() as u64 <= max, "Слишком большой ответ");
    Ok(bytes)
}
pub fn text(url: &str) -> Result<String> {
    Ok(String::from_utf8(bounded(
        client().get(url).send()?.error_for_status()?,
        12 * MB,
    )?)?)
}
fn put(path: &Path, bytes: &[u8]) -> Result<()> {
    let _guard = WRITER.lock().unwrap();
    fs::create_dir_all(root())?;
    if fs::metadata(path).is_ok_and(|m| m.len() == bytes.len() as u64)
        && fs::read(path).is_ok_and(|v| v == bytes)
    {
        return Ok(());
    }
    let tmp = path.with_extension(format!("{}.tmp", std::process::id()));
    let result = fs::write(&tmp, bytes).and_then(|_| fs::rename(&tmp, path));
    if result.is_err() {
        let _ = fs::remove_file(tmp);
    }
    result?;
    Ok(())
}
pub fn save(key: &str, data: &Value, state: &State) {
    let Some(rows) = data[key].as_array().filter(|v| !v.is_empty()) else {
        return;
    };
    let links = state.links.lock().unwrap();
    let urls: HashMap<_, _> = rows
        .iter()
        .filter_map(|row| {
            let id = row["id"].as_str()?;
            Some((id, links.get(id)?))
        })
        .collect();
    let bytes = serde_json::to_vec(&(data, urls)).unwrap_or_default();
    drop(links);
    if bytes.len() <= 8 * MB as usize {
        let _ = put(&root().join(format!("{key}.json")), &bytes);
    }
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
    let file = fs::File::open(root().join(format!("{key}.json"))).ok()?;
    let modified = file.metadata().ok()?.modified().ok()?;
    let (mut data, urls): (Value, HashMap<String, String>) =
        serde_json::from_slice(&bounded(file, 8 * MB).ok()?).ok()?;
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
    if key == "project" {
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
    Some(
        json!({(key): rows,"cached":time::OffsetDateTime::from(modified).format(&time::format_description::well_known::Rfc3339).ok()?}),
    )
}
// This file can populate the list, but never the native connection table.
// Only retain public presentation fields. Do not cache hosts, ports or status.
#[derive(serde::Serialize, serde::Deserialize)]
struct DisplayServer {
    id: String,
    name: String,
    players: u32,
    max: u32,
}

fn display_servers(rows: Vec<DisplayServer>) -> Option<Vec<DisplayServer>> {
    let mut ids = std::collections::HashSet::new();
    if !(1..=128).contains(&rows.len())
        || !rows.iter().all(|s| {
            s.id.strip_prefix("server")
                .is_some_and(|id| id.parse::<u64>().is_ok_and(|v| v.to_string() == id))
                && ids.insert(&s.id)
                && !s.name.trim().is_empty()
                && s.name.len() <= 128
        })
    {
        return None;
    }
    Some(rows)
}

pub fn save_servers(list: &Value) {
    if let Some(rows) = serde_json::from_value(list.clone())
        .ok()
        .and_then(display_servers)
    {
        if let Ok(bytes) = serde_json::to_vec(
            &json!({"rows":rows,"time":time::OffsetDateTime::now_utc().unix_timestamp()}),
        ) {
            let _ = put(&root().join("servers.json"), &bytes);
        }
    }
}

pub fn saved_servers() -> Option<Value> {
    let file = fs::File::open(root().join("servers.json")).ok()?;
    snapshot(
        &bounded(file, 64 * 1024).ok()?,
        time::OffsetDateTime::now_utc().unix_timestamp(),
    )
}

fn snapshot(bytes: &[u8], now: i64) -> Option<Value> {
    let mut value: Value = serde_json::from_slice(bytes).ok()?;
    let time = value["time"].as_i64()?;
    if !(1..=now).contains(&time) {
        return None;
    }
    let rows = display_servers(serde_json::from_value(value["rows"].take()).ok()?)?;
    Some(json!({"rows":rows,"time":time*1000}))
}

const ARTICLE_LIMIT: u64 = 256 * 1024;
fn article_file(url: &str) -> PathBuf {
    root().join(format!("{:x}.article", Sha256::digest(url.as_bytes())))
}
pub fn save_article(url: &str, lines: &[String], video: Option<&str>) {
    if (lines.is_empty() && video.is_none()) || lines.len() > 300 {
        return;
    }
    if let Ok(bytes) = serde_json::to_vec(&json!({"lines":lines,"video":video})) {
        if bytes.len() as u64 <= ARTICLE_LIMIT && put(&article_file(url), &bytes).is_ok() {
            prune(&root(), "article", 4 * MB);
        }
    }
}
#[derive(serde::Deserialize)]
pub struct SavedArticle {
    pub lines: Vec<String>,
    pub video: Option<String>,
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
            serde_json::from_slice(&bytes).map(|lines| SavedArticle { lines, video: None })
        })
        .ok()?;
    story.video = story.video.filter(|id| valid_video(id));
    ((!story.lines.is_empty() || story.video.is_some()) && story.lines.len() <= 300)
        .then_some(story)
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

fn picture(url: &str, archive: bool) -> Result<Vec<u8>> {
    let file = root().join(format!("{:x}.img", Sha256::digest(url.as_bytes())));
    let local = fs::File::open(&file)
        .ok()
        .and_then(|f| bounded(f, 5 * MB).ok());
    if let Some(bytes) = local {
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
    ensure!(
        bytes.starts_with(&[255, 216, 255])
            || bytes.starts_with(b"\x89PNG")
            || bytes.get(8..12) == Some(b"WEBP")
            || bytes.get(4..12) == Some(b"ftypavif")
    );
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
    let mime = if bytes.starts_with(&[255, 216, 255]) {
        "image/jpeg"
    } else if bytes.starts_with(b"\x89PNG") {
        "image/png"
    } else if bytes.get(8..12) == Some(b"WEBP") {
        "image/webp"
    } else if bytes.get(4..12) == Some(b"ftypavif") {
        "image/avif"
    } else {
        return None;
    };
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
pub fn manage(clear: bool) -> Result<u64> {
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
    #[test]
    fn snapshot_is_display_only_and_never_uses_untrusted_destinations() {
        let row = serde_json::json!({"id":"server8","name":"Example","players":12,"max":100,
            "host":"invalid.example","online":true,"port":1111});
        let decode = |rows: Vec<serde_json::Value>, time: i64| {
            super::snapshot(
                serde_json::json!({"rows":rows,"time":time})
                    .to_string()
                    .as_bytes(),
                100,
            )
        };
        let saved = decode(vec![row.clone()], 99).unwrap();
        assert_eq!(saved["time"], 99000);
        assert_eq!(
            saved["rows"][0],
            serde_json::json!({"id":"server8","name":"Example","players":12,"max":100})
        );
        assert!(decode(vec![row.clone(), row.clone()], 90).is_none());
        assert!(decode(vec![row], 101).is_none());
        assert!(decode(vec![], 90).is_none());
        assert!(super::snapshot(b"bad", 100).is_none());
    }
    use super::*;
    #[test]
    fn limits() {
        assert!(bounded(&b"abc"[..], 2).is_err());
        assert!(bounded(&b"abc"[..], 3).is_ok())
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
    fn links() {
        assert!(valid_image(
            "https://i.ytimg.com/vi/0gOSGfqpLfU/maxresdefault.jpg"
        ));
        assert!(!valid_image("https://i.ytimg.com/vi/0gOSGfqpLfU/other.jpg"));
        assert!(!valid_image("https://i.ytimg.com/vi/../maxresdefault.jpg"));
        assert!(!valid_image(
            "https://i.ytimg.com.other.test/vi/0gOSGfqpLfU/maxresdefault.jpg"
        ));
        assert!(valid_link("article12", "https://gta5rp.com/news/test-1"));
        assert!(!valid_link("server1", "https://gta5rp.com/news/test"));
        assert!(!valid_image(
            "https://storage.gta5rp.com/images/news/../../admin"
        ));
        assert!(!valid_image("https://example.com/images/news/test"));
    }
}
