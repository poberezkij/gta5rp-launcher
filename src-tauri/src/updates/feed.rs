use super::{cache, client, verify, verify_signature, Version, FIRST_V2, REPO};
use anyhow::{ensure, Context, Result};
use base64::{engine::general_purpose::STANDARD, Engine};
use reqwest::{header::HeaderMap, StatusCode};
use serde_json::Value;
use std::{
    sync::atomic::{AtomicU64, Ordering},
    time::{Duration, SystemTime, UNIX_EPOCH},
};

static RETRY_AT: AtomicU64 = AtomicU64::new(0);

pub(super) fn interval() -> Duration {
    Duration::from_secs(900)
}

pub(super) fn decode(bytes: &[u8]) -> Option<Vec<Value>> {
    let envelope: Value = serde_json::from_slice(bytes).ok()?;
    let payload = envelope["payload"].as_str()?;
    let message = format!("{REPO}|index-v1|{payload}");
    let signature = envelope["signature"].as_str()?;
    let legacy = verify_signature(false, message.as_bytes(), signature).is_none();
    if legacy {
        verify_signature(true, message.as_bytes(), signature)?;
    }
    let rows: Vec<Value> = serde_json::from_slice(&STANDARD.decode(payload).ok()?).ok()?;
    if !(1..=30).contains(&rows.len()) {
        return None;
    }
    // A previous catalog remains usable for offline rollback, never for a new release.
    let latest = super::version(rows[0]["tag_name"].as_str()?)?;
    if legacy != (latest < FIRST_V2) {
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

fn select(
    catalog: Result<Vec<Value>>,
    tag: Option<&str>,
    floor: Version,
    api: impl FnOnce(Option<&str>) -> Result<Vec<Value>>,
) -> Result<Vec<Value>> {
    if let Ok(rows) = catalog {
        let latest = rows
            .first()
            .and_then(|r| super::version(r["tag_name"].as_str()?));
        if latest.is_some_and(|v| v >= floor)
            && tag.is_none_or(|t| rows.iter().any(|r| r["tag_name"] == t))
        {
            return Ok(rows);
        }
    }
    api(tag)
}

pub(super) fn load(tag: Option<&str>, floor: Version) -> Result<Vec<Value>> {
    ensure!(
        tag.is_none_or(|s| super::version(s).is_some()),
        "Неверная версия"
    );
    select(github_catalog(), tag, floor, github)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn github_catalog_falls_back_to_api_when_unusable() -> Result<()> {
        assert_eq!(interval().as_secs(), 900);
        let catalog = || Ok(vec![json!({"tag_name":"v0.9.20"})]);
        let api = |_: Option<&str>| Ok(vec![]);
        assert_eq!(
            select(catalog(), None, FIRST_V2, |_| panic!("unexpected API call"))?.len(),
            1
        );
        assert!(select(catalog(), None, [0, 9, 21], api)?.is_empty());
        assert!(select(catalog(), Some("v0.9.19"), FIRST_V2, api)?.is_empty());
        assert!(select(Err(anyhow::anyhow!("offline")), None, FIRST_V2, api)?.is_empty());
        Ok(())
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
    fn untrusted_index_cannot_supply_metadata_or_host() {
        for bytes in [&b"[]"[..], br#"{"payload":"W10=","signature":"AAAA"}"#, b""] {
            assert!(decode(bytes).is_none());
        }
    }

    #[test]
    #[ignore = "Downloads the latest signed launcher from GitHub Releases"]
    fn live_github_catalog_and_download() -> Result<()> {
        use sha2::{Digest, Sha256};
        use std::io::Read;

        let rows = github_catalog()?;
        let pkg = verify(&rows[0], [0; 3]).context("No signed release")?;
        let response = client()
            .get(&pkg.url)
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
    fn verify_local_catalog_when_staged() -> Result<()> {
        let path = std::env::var_os("GTA5RP_TEST_INDEX").context("GTA5RP_TEST_INDEX")?;
        let path = std::path::PathBuf::from(path);
        let bytes = std::fs::read(&path)?;
        let rows = decode(&bytes).context("bad catalog")?;
        for (i, row) in rows.iter().enumerate() {
            let pkg = verify(row, [0; 3]).context("invalid package")?;
            assert!(verify(row, pkg.v).is_none());
            if i == 0 {
                assert_eq!(pkg.v, super::super::installed());
                let mut exe = std::fs::File::open(path.with_file_name(super::super::FILE))?;
                assert_eq!(exe.metadata()?.len(), pkg.size);
                assert_eq!(super::super::digest(&mut exe)?, pkg.hash);
            }
            let mut fake = row.clone();
            fake["assets"][0]["digest"] = json!(format!("sha256:{}", "0".repeat(64)));
            assert!(verify(&fake, [0; 3]).is_none());
        }
        let mut envelope: Value = serde_json::from_slice(&bytes)?;
        let mut changed = rows;
        changed[0]["published_at"] = json!("2000-01-01T00:00:00Z");
        envelope["payload"] = json!(STANDARD.encode(serde_json::to_vec(&changed)?));
        assert!(decode(&serde_json::to_vec(&envelope)?).is_none());
        Ok(())
    }
}
