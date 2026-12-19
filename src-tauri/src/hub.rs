//! Public, read-only rosters and bulletins. Isolated from game addresses and updates.
use crate::{State, Window};
use anyhow::{ensure, Result};
use serde_json::Value;
use std::{
    io::Read,
    sync::{atomic::Ordering, LazyLock},
    time::Duration,
};
use tauri::Manager;

const SERVERS: [&str; 8] = [
    "downtown", "eclipse", "rockford", "redwood", "murrieta", "chiliad", "mirror", "blaine",
];
const LIMIT: u64 = 256 * 1024;

pub fn discord_profile(id: &str) -> Result<String> {
    ensure!(
        (17..=20).contains(&id.len())
            && !id.starts_with('0')
            && id.bytes().all(|b| b.is_ascii_digit())
            && id.parse::<u64>().is_ok(),
        "Некорректный профиль Discord"
    );
    Ok(format!("https://discord.com/users/{id}"))
}

pub fn valid_source(url: &str) -> bool {
    static SOURCE: LazyLock<regex::Regex> = LazyLock::new(|| {
        regex::Regex::new(
        r"\Ahttps://(?:forum\.gta5rp\.com/threads/spisok-liderov(?:-fraktsii)?\.[0-9]+/post-[0-9]+|discord\.com/channels/[0-9]+/[0-9]+/[0-9]+)\z"
    ).unwrap()
    });
    url.len() <= 150 && SOURCE.is_match(url)
}

pub fn bulletin_link(url: &str) -> bool {
    static SOURCE: LazyLock<regex::Regex> = LazyLock::new(|| {
        regex::Regex::new(r"\Ahttps://(?:gta5rp\.com/news/[a-zA-Z0-9_-]+|forum\.gta5rp\.com/threads/(?:[A-Za-z0-9_-]+\.)?[0-9]+/(?:post-[0-9]+)?)\z").unwrap()
    });
    valid_source(url) || (url.len() <= 300 && SOURCE.is_match(url))
}

fn request_url(server: &str, section: &str, offset: u32) -> Result<String> {
    if server == "all" {
        ensure!(
            matches!(section, "news" | "events") && offset <= 800 && offset.is_multiple_of(200)
        );
        return Ok(format!(
            "https://5rphub.ru/v1/{section}?limit=200&offset={offset}"
        ));
    }
    ensure!(SERVERS.contains(&server));
    ensure!(matches!(
        section,
        "leaders" | "administration" | "leaders/history"
    ));
    ensure!(
        offset == 0
            || (section == "leaders/history" && offset <= 9900 && offset.is_multiple_of(100))
    );
    Ok(format!(
        "https://5rphub.ru/v1/{section}?server={server}&limit=100&offset={offset}"
    ))
}

fn validate(body: &[u8], server: &str, section: &str, offset: u32) -> Result<Value> {
    let v: Value = serde_json::from_slice(body)?;
    let rows = v["items"]
        .as_array()
        .ok_or_else(|| anyhow::anyhow!("items"))?;
    let feed = server == "all" && matches!(section, "news" | "events");
    let limit = if feed { 200 } else { 100 };
    ensure!(rows.len() <= limit && v["count"] == rows.len());
    ensure!(
        v.get("next_offset").is_some()
            && (v["next_offset"].is_null()
                || ((feed || section == "leaders/history")
                    && rows.len() == limit
                    && v["next_offset"] == offset + limit as u32))
    );
    for row in rows {
        if feed {
            ensure!(
                (section == "news" && row["kind"] == "project" && row["server"].is_null())
                    || SERVERS.contains(&row["server"].as_str().unwrap_or(""))
            );
            ensure!(bulletin_link(row["source_url"].as_str().unwrap_or("")));
            for key in ["topic_url", "primary_url"] {
                ensure!(row[key].is_null() || bulletin_link(row[key].as_str().unwrap_or("")));
            }
            continue;
        }
        ensure!(row["server"] == server);
        if section != "administration" {
            let url = row["source_url"].as_str().unwrap_or("");
            ensure!(valid_source(url));
            ensure!(url.starts_with("https://discord.com/") == (row["source"] == "discord"));
        }
    }
    Ok(v)
}

fn fetch(server: &str, section: &str, offset: u32) -> Result<Value> {
    static HTTP: LazyLock<reqwest::blocking::Client> = LazyLock::new(|| {
        reqwest::blocking::Client::builder()
            .https_only(true)
            .user_agent(concat!("GTA5RP-Launcher/", env!("CARGO_PKG_VERSION")))
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(8))
            .build()
            .unwrap()
    });
    let response = HTTP.get(request_url(server, section, offset)?).send()?;
    ensure!(response.status() == 200);
    let mut body = Vec::new();
    response.take(LIMIT + 1).read_to_end(&mut body)?;
    ensure!(body.len() as u64 <= LIMIT);
    validate(&body, server, section, offset)
}

#[tauri::command]
pub async fn roster_page(
    window: Window,
    server: String,
    section: String,
    offset: u32,
) -> Result<Value, String> {
    if window.label() != "main" || !window.state::<State>().accepted.load(Ordering::Acquire) {
        return Err("Недоступно до принятия соглашения".into());
    }
    tauri::async_runtime::spawn_blocking(move || fetch(&server, &section, offset))
        .await
        .map_err(|_| "Ошибка запроса")?
        .map_err(|_| "Нет ответа от 5RP Hub".into())
}

pub fn inbox() -> Option<std::path::PathBuf> {
    let root =
        std::path::PathBuf::from(std::env::var_os("LOCALAPPDATA")?).join(r"5RP Hub\Collector");
    let folder = root.join("inbox");
    (root.join("enabled").is_file() && folder.is_dir()).then_some(folder)
}

// Opt-in start signal only. No script paths, SSH material or uploader in the application.
// Task Scheduler owns the action and runs it as the interactive user without elevation.
pub fn notify_owner() {
    use std::{os::windows::process::CommandExt, path::PathBuf, process::Command};
    let Some(system) = std::env::var_os("SystemRoot") else {
        return;
    };
    std::thread::spawn(move || {
        let _ = Command::new(PathBuf::from(system).join(r"System32\schtasks.exe"))
            .args(["/Run", "/TN", "5RP Hub - Import roster"])
            .creation_flags(0x08000000)
            .status();
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn profile_is_a_discord_user_link_only() {
        let link = discord_profile("123456789012345678").unwrap();
        assert_eq!(link, "https://discord.com/users/123456789012345678");
        assert!(!valid_source(&link));
        for id in [
            "",
            "12",
            "000000000000000000",
            "12345678901234567/",
            "18446744073709551616",
            "https://example.com",
        ] {
            assert!(discord_profile(id).is_err());
        }
    }

    #[test]
    fn rejects_foreign_and_malformed_requests() {
        assert!(request_url("mirror", "leaders/history", 100).is_ok());
        assert!(request_url("mirror&token", "leaders", 0).is_err());
        assert!(request_url("mirror", "../news", 0).is_err());
        assert!(request_url("mirror", "administration", 1).is_err());
        assert!(!valid_source(
            "https://discord.com.evil.example/channels/1/2/3"
        ));
        assert!(!valid_source("https://discord.com/channels/1/2/3?go=x"));
        assert!(valid_source(
            "https://forum.gta5rp.com/threads/spisok-liderov-fraktsii.3424001/post-10107585"
        ));
        let wrong = br#"{"items":[{"server":"eclipse"}],"count":1,"next_offset":null}"#;
        assert!(validate(wrong, "mirror", "administration", 0).is_err());
        assert!(validate(wrong, "eclipse", "leaders", 0).is_err());
        assert!(validate(wrong, "eclipse", "administration", 0).is_ok());
    }
    #[test]
    fn bulletins_are_read_only_and_links_are_scoped() {
        assert!(request_url("all", "news", 0).is_ok());
        assert!(request_url("all", "events", 200).is_ok());
        assert!(request_url("all", "events?server=x", 0).is_err());
        assert!(request_url("all", "events", 1000).is_err());
        assert!(bulletin_link("https://forum.gta5rp.com/threads/leader.12/"));
        assert!(!bulletin_link(
            "https://forum.gta5rp.com/threads/leader.12/?next=evil"
        ));
        assert!(!bulletin_link("https://gta5rp.com/news/../"));
        assert!(!bulletin_link("https://gta5rp.com.evil/news/story"));
    }
    #[test]
    #[ignore = "live 5RP Hub"]
    fn public_roster() {
        for section in ["news", "events"] {
            fetch("all", section, 0).unwrap();
        }
        for section in ["leaders", "administration", "leaders/history"] {
            let page = fetch("mirror", section, 0).unwrap();
            assert!(page["count"].as_u64().unwrap() > 0);
        }
    }
}
