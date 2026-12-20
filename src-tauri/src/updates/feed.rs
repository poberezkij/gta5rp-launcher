use super::{cache, client, verify, verify_signature, Package, Version, FILE, REPO};
use anyhow::{ensure, Context, Result};
use base64::{engine::general_purpose::STANDARD, Engine};
use reqwest::{blocking::Client, header::HeaderMap, StatusCode, Url};
use serde_json::Value;
use std::{
    sync::atomic::{AtomicU64, Ordering},
    time::{Duration, SystemTime, UNIX_EPOCH},
};

static RETRY_AT: AtomicU64 = AtomicU64::new(0);

// Only a build-time setting can select a mirror. Neither a response nor the WebView can supply a host.
fn origin(value: &str) -> Option<String> {
    let url = Url::parse(value).ok()?;
    let base = url.origin().ascii_serialization();
    (url.scheme() == "https" && url.has_host() && (value == base || value == format!("{base}/")))
        .then(|| format!("{base}/launcher/v1"))
}

fn mirror_root(config: Option<&str>) -> Option<String> {
    match config {
        Some("github") => None,
        value => origin(value.unwrap_or("https://5rphub.ru")),
    }
}

fn root() -> Option<String> {
    mirror_root(option_env!("GTA5RP_UPDATE_ORIGIN"))
}

pub(super) fn interval() -> Duration {
    Duration::from_secs(if root().is_some() { 300 } else { 900 })
}

pub(super) fn mirror_client() -> Result<Client> {
    Ok(Client::builder()
        .user_agent("GTA5RP-Launcher")
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(4))
        .timeout(Duration::from_secs(6))
        .build()?)
}

pub(super) fn decode(bytes: &[u8]) -> Option<Vec<Value>> {
    let envelope: Value = serde_json::from_slice(bytes).ok()?;
    let payload = envelope["payload"].as_str()?;
    verify_signature(
        format!("{REPO}|index-v1|{payload}").as_bytes(),
        envelope["signature"].as_str()?,
    )?;
    let rows: Vec<Value> = serde_json::from_slice(&STANDARD.decode(payload).ok()?).ok()?;
    if !(1..=30).contains(&rows.len()) || rows[0]["mirrored"] != true {
        return None;
    }
    let mut previous = None;
    for row in &rows {
        let pkg = verify(row, [0; 3])?;
        if previous.is_some_and(|v| v <= pkg.v) {
            return None;
        }
        previous = Some(pkg.v);
    }
    Some(rows)
}

fn read_response(response: reqwest::blocking::Response, limit: u64) -> Result<Vec<u8>> {
    let len = response.content_length();
    cache::bounded_with_size(response, limit, len)
}

fn mirror(base: &str) -> Result<Vec<Value>> {
    let response = mirror_client()?.get(format!("{base}/index.json")).send()?;
    ensure!(response.status() == StatusCode::OK);
    decode(&read_response(response, 1024 * 1024)?).context("Недействительная подпись каталога")
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}
pub(super) fn retry_at() -> u64 {
    let time = RETRY_AT.load(Ordering::Relaxed);
    if time > now() {
        time
    } else {
        0
    }
}

fn retry_time(status: StatusCode, headers: &HeaderMap, current: u64) -> Option<u64> {
    let number = |name: &str| headers.get(name)?.to_str().ok()?.parse::<u64>().ok();
    let retry = number("retry-after");
    let exhausted = number("x-ratelimit-remaining") == Some(0);
    if status != StatusCode::TOO_MANY_REQUESTS
        && !(status == StatusCode::FORBIDDEN && (exhausted || retry.is_some()))
    {
        return None;
    }
    let deadline = retry
        .map(|s| current.saturating_add(s))
        .or_else(|| number("x-ratelimit-reset").filter(|_| exhausted))
        .filter(|t| *t > current)
        .unwrap_or(current + 60);
    Some(deadline.min(current + 86400))
}

// The same signed catalog is a public release asset. No GitHub API quota is needed.
fn github_catalog() -> Result<Vec<Value>> {
    let response = client()
        .get(format!(
            "https://github.com/{REPO}/releases/latest/download/index.json"
        ))
        .timeout(Duration::from_secs(5))
        .send()?;
    ensure!(response.status() == StatusCode::OK);
    decode(&read_response(response, 1024 * 1024)?).context("Не удалось проверить каталог GitHub")
}
pub(super) fn github(tag: Option<&str>) -> Result<Vec<Value>> {
    ensure!(retry_at() == 0, "Лимит запросов GitHub");
    let api = format!("https://api.github.com/repos/{REPO}/releases");
    let url = match tag {
        Some(v) => format!("{api}/tags/{v}"),
        None => format!("{api}?per_page=30"),
    };
    let response = client().get(url).send()?;
    if let Some(deadline) = retry_time(response.status(), response.headers(), now()) {
        RETRY_AT.fetch_max(deadline, Ordering::Relaxed);
    }
    let bytes = read_response(response.error_for_status()?, 12 * 1024 * 1024)?;
    Ok(if tag.is_some() {
        vec![serde_json::from_slice(&bytes)?]
    } else {
        serde_json::from_slice(&bytes)?
    })
}

pub(super) struct Feed {
    pub(super) rows: Vec<Value>,
    base: Option<String>,
}
impl Feed {
    pub(super) fn source(&self) -> &'static str {
        if self.base.is_some() {
            "mirror"
        } else {
            "github"
        }
    }

    pub(super) fn package(&self, row: &Value, current: Version) -> Option<Package> {
        let mut pkg = verify(row, current)?;
        if let Some(base) = &self.base {
            if row["mirrored"] == true {
                let tag = row["tag_name"].as_str()?;
                pkg.mirror = Some(format!("{base}/{tag}/{FILE}"));
            }
        }
        Some(pkg)
    }
}

fn select(
    base: Option<String>,
    tag: Option<&str>,
    floor: Version,
    primary: impl FnOnce(&str) -> Result<Vec<Value>>,
    backup: impl FnOnce(Option<&str>) -> Result<Vec<Value>>,
) -> Result<Feed> {
    if let Some(base) = base {
        if let Ok(rows) = primary(&base) {
            let latest = rows
                .first()
                .and_then(|r| super::version(r["tag_name"].as_str()?));
            if latest.is_some_and(|v| v >= floor)
                && tag.is_none_or(|t| rows.iter().any(|r| r["tag_name"] == t))
            {
                return Ok(Feed {
                    rows,
                    base: Some(base),
                });
            }
        }
    }
    Ok(Feed {
        rows: backup(tag)?,
        base: None,
    })
}

pub(super) fn load(tag: Option<&str>, floor: Version) -> Result<Feed> {
    ensure!(
        tag.is_none_or(|s| super::version(s).is_some()),
        "Неверная версия"
    );
    select(root(), tag, floor, mirror, |tag| {
        if let Ok(rows) = github_catalog() {
            if rows
                .first()
                .and_then(|r| super::version(r["tag_name"].as_str()?))
                .is_some_and(|v| v >= floor)
                && tag.is_none_or(|t| rows.iter().any(|r| r["tag_name"] == t))
            {
                return Ok(rows);
            }
        }
        github(tag)
    })
}

fn freshest(local: Feed, remote: Result<Vec<Value>>) -> Feed {
    let latest = |rows: &[Value]| {
        rows.first()
            .and_then(|r| super::version(r["tag_name"].as_str()?))
    };
    if let Ok(rows) = remote {
        if latest(&rows) > latest(&local.rows) {
            return Feed { rows, base: None };
        }
    }
    local
}

pub(super) fn history(floor: Version, manual: bool) -> Result<Feed> {
    let local = load(None, floor)?;
    // Only explicit checks compare both catalogs. Automatic polling stays on the mirror.
    if manual && local.base.is_some() {
        Ok(freshest(local, github_catalog()))
    } else {
        Ok(local)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn production_mirror_and_github_only_builds() {
        assert_eq!(
            mirror_root(None).as_deref(),
            Some("https://5rphub.ru/launcher/v1")
        );
        assert_eq!(mirror_root(Some("github")), None);
        assert_eq!(mirror_root(Some("https://5rphub.ru/launcher/v1/")), None);
    }

    #[test]
    fn only_canonical_https_origins() {
        assert_eq!(
            origin("https://updates.example/").unwrap(),
            "https://updates.example/launcher/v1"
        );
        assert!(origin("https://192.0.2.10").is_some());
        for invalid in [
            "http://updates.example",
            "https://u@updates.example",
            "https://updates.example/path",
            "https://updates.example?url=https://other.example",
            "https://updates.example/#",
            "file:///tmp",
            "",
        ] {
            assert!(origin(invalid).is_none());
        }
    }

    #[test]
    fn limit_uses_retry_after_then_reset_and_never_ordinary_403() {
        let mut h = HeaderMap::new();
        assert_eq!(retry_time(StatusCode::FORBIDDEN, &h, 1000), None);
        assert_eq!(
            retry_time(StatusCode::TOO_MANY_REQUESTS, &h, 1000),
            Some(1060)
        );
        h.insert("x-ratelimit-remaining", "0".parse().unwrap());
        h.insert("x-ratelimit-reset", "2000".parse().unwrap());
        assert_eq!(retry_time(StatusCode::FORBIDDEN, &h, 1000), Some(2000));
        h.insert("retry-after", "100".parse().unwrap());
        assert_eq!(
            retry_time(StatusCode::TOO_MANY_REQUESTS, &h, 1000),
            Some(1100)
        );
        assert_eq!(retry_time(StatusCode::OK, &h, 1000), None);
    }

    #[test]
    fn primary_and_stale_or_missing_fallback() -> Result<()> {
        let root = origin("https://updates.example");
        let ok = |_: &str| Ok(vec![json!({"tag_name":"v0.8.35"})]);
        let gh = |_: Option<&str>| Ok(vec![]);
        let floor = [0, 8, 35];
        assert_eq!(
            select(root.clone(), None, floor, ok, |_| panic!(
                "unexpected GitHub call"
            ))?
            .source(),
            "mirror"
        );
        assert_eq!(
            select(root.clone(), None, [0, 8, 36], ok, gh)?.source(),
            "github"
        );
        assert_eq!(
            select(root.clone(), Some("v0.8.34"), floor, ok, gh)?.source(),
            "github"
        );
        assert_eq!(
            select(root, None, floor, |_| anyhow::bail!("offline"), gh)?.source(),
            "github"
        );
        assert_eq!(
            select(None, None, floor, |_| panic!("unexpected mirror call"), gh)?.source(),
            "github"
        );
        Ok(())
    }

    #[test]
    fn manual_check_prefers_newer_catalog_only() {
        let rows = |tag: &str| vec![json!({"tag_name":tag})];
        let local = || Feed {
            rows: rows("v0.8.57"),
            base: Some("https://updates.example".into()),
        };
        for other in [
            Ok(rows("v0.8.56")),
            Ok(rows("v0.8.57")),
            Err(anyhow::anyhow!("timeout")),
        ] {
            assert_eq!(freshest(local(), other).source(), "mirror");
        }
        assert_eq!(freshest(local(), Ok(rows("v0.8.59"))).source(), "github");
    }

    #[test]
    fn untrusted_index_cannot_supply_metadata_or_host() {
        for bytes in [&b"[]"[..], br#"{"payload":"W10=","signature":"AAAA"}"#, b""] {
            assert!(decode(bytes).is_none());
        }
    }

    #[test]
    #[ignore = "Downloads the latest signed launcher from the public mirror"]
    fn live_mirror_and_homepage_download() -> Result<()> {
        use sha2::{Digest, Sha256};
        use std::io::Read;

        let base = mirror_root(None).unwrap();
        let feed = select(Some(base.clone()), None, [0; 3], mirror, |_| {
            anyhow::bail!("Expected a valid signed index from the mirror")
        })?;
        let pkg = feed
            .package(&feed.rows[0], [0; 3])
            .context("No signed release")?;
        let client = mirror_client()?;
        let versioned = client
            .head(pkg.mirror.context("Missing download path")?)
            .send()?;
        ensure!(versioned.status() == StatusCode::OK);
        ensure!(versioned.headers()["content-length"].to_str()? == pkg.size.to_string());

        let response = client
            .get(format!("{base}/{FILE}"))
            .timeout(Duration::from_secs(90))
            .send()?;
        ensure!(response.status() == StatusCode::OK && response.content_length() == Some(pkg.size));
        let mut hash = Sha256::new();
        ensure!(std::io::copy(&mut response.take(pkg.size + 1), &mut hash)? == pkg.size);
        assert_eq!(format!("{:x}", hash.finalize()), pkg.hash);
        Ok(())
    }

    #[test]
    #[ignore = "Requires GTA5RP_TEST_INDEX pointing to a staged release index"]
    fn verify_local_mirror_when_staged() -> Result<()> {
        let path = std::env::var_os("GTA5RP_TEST_INDEX").context("GTA5RP_TEST_INDEX")?;
        let path = std::path::PathBuf::from(path);
        let bytes = std::fs::read(&path)?;
        let rows = decode(&bytes).context("bad mirror")?;
        let feed = Feed {
            rows,
            base: origin("https://updates.example"),
        };
        for row in &feed.rows {
            let tag = row["tag_name"].as_str().unwrap();
            let pkg = feed.package(row, [0; 3]).unwrap();
            assert!(feed.package(row, pkg.v).is_none());
            if row["mirrored"] == true {
                assert_eq!(
                    pkg.mirror.unwrap(),
                    format!("https://updates.example/launcher/v1/{tag}/{FILE}")
                );
                let mut exe = std::fs::File::open(path.parent().unwrap().join(tag).join(FILE))?;
                assert_eq!(exe.metadata()?.len(), pkg.size);
                assert_eq!(super::super::digest(&mut exe)?, pkg.hash);
            } else {
                assert!(pkg.mirror.is_none());
            }
            let mut fake = row.clone();
            fake["assets"][0]["digest"] = json!(format!("sha256:{}", "0".repeat(64)));
            assert!(feed.package(&fake, [0; 3]).is_none());
        }
        let mut envelope: Value = serde_json::from_slice(&bytes)?;
        let mut changed = feed.rows;
        changed[0]["published_at"] = json!("2000-01-01T00:00:00Z");
        envelope["payload"] = json!(STANDARD.encode(serde_json::to_vec(&changed)?));
        assert!(decode(&serde_json::to_vec(&envelope)?).is_none());
        Ok(())
    }
}
