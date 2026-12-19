use crate::{cache, State};
use anyhow::{ensure, Context, Result};
use regex::Regex;
use serde_json::{json, Value};
use std::sync::LazyLock;
use std::{collections::HashMap, time::Instant};
const BLOG: &str = "https://wiki.gta5rp.com/dev-blog";
#[cfg(test)]
mod tests;
pub fn link(k: &str) -> Option<&'static str> {
    Some(match k {
        "donate" => "https://gta5rp.com/donate",
        "profile" => "https://gta5rp.com/login",
        "news" => "https://gta5rp.com/news",
        "support" => "https://gta5rp.com/user/report",
        "music" => "https://gta5rp.com/user/boombox",
        "wiki" => "https://wiki.gta5rp.com",
        "forum" => "https://forum.gta5rp.com",
        "discord" => "https://discord.gg/gta5roleplay",
        "vk" => "https://vk.com/gta5rp",
        "telegram" => "https://t.me/gta5rp",
        "youtube" => "https://www.youtube.com/@GTA5RP",
        "buy" => "https://gtav.playkeys.com/purchase",
        "releaseArchive" => "https://github.com/poberezkij/gta5rp-launcher/releases",
        "release" => "https://github.com/poberezkij/gta5rp-launcher/releases/latest",
        "devblog" => BLOG,
        "requirements" => "https://store.rockstargames.com/en/game/buy-gta-v",
        _ => return None,
    })
}

#[derive(Clone, Debug)]
pub struct Endpoint {
    pub host: String,
    pub port: u16,
    pub name: String,
    pub online: bool,
    pub timestamp: Instant,
}
pub fn valid_host(s: &str) -> bool {
    s.strip_suffix(".gta5rp.com").is_some_and(|p| {
        !p.is_empty()
            && !p.starts_with('-')
            && !p.ends_with('-')
            && p.len() <= 63
            && p.bytes()
                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-')
    })
}
// Keep transport errors distinguishable even if the request itself succeeded
// and it was the body (HTML/JSON or required fields) that changed.
pub fn issue(error: &anyhow::Error) -> &'static str {
    if let Some(http) = error.downcast_ref::<reqwest::Error>() {
        return if http.is_status() || http.is_redirect() {
            "site"
        } else {
            "network"
        };
    }
    if error.is::<std::io::Error>() {
        "network"
    } else {
        "format"
    }
}

fn page(html: &str) -> Result<Value> {
    let json = html
        .split_once("<script id=\"__NEXT_DATA__\"")
        .and_then(|(_, s)| s.split_once('>'))
        .and_then(|(_, s)| s.split_once("</script>"))
        .context("Формат портала изменился")?
        .0;
    let mut doc: Value = serde_json::from_str(json)?;
    Ok(doc
        .pointer_mut("/props/pageProps/values")
        .context("Нет данных")?
        .take())
}
pub fn fetch(state: &State, project: bool) -> Result<Value> {
    let html = cache::text(if project {
        "https://gta5rp.com/news"
    } else {
        "https://gta5rp.com"
    })?;
    parse_page(state, project, &html)
}

fn parse_page(state: &State, project: bool, html: &str) -> Result<Value> {
    let values = page(html)?;
    let mut list = vec![];
    let mut articles = serde_json::Map::new();
    let mut servers = HashMap::new();
    for v in values.as_object().context("Нет данных")?.values() {
        if !project {
            for item in v.as_array().into_iter().flatten() {
                let (Some(host), Some(port), Some(id), Some(name)) = (
                    item["host"].as_str(),
                    item["port"].as_u64(),
                    item["id"].as_u64(),
                    item["name"].as_str(),
                ) else {
                    continue;
                };
                if !valid_host(host)
                    || !(1..=65535).contains(&port)
                    || name.trim().is_empty()
                    || !item["status"].is_boolean()
                    || !item["players"].is_u64()
                    || !item["max_players"].is_u64()
                {
                    continue;
                }
                let id = format!("server{id}");
                ensure!(!servers.contains_key(&id), "Повторный ID сервера");
                let online = item["status"].as_bool().unwrap_or(false);
                list.push(json!({"id":id,"name":name,"icon":item["ico"].as_str(),"players":item["players"].as_u64().unwrap_or(0),"max":item["max_players"].as_u64().unwrap_or(0),"online":online}));
                servers.insert(
                    id,
                    Endpoint {
                        host: host.into(),
                        port: port as u16,
                        name: name.into(),
                        online,
                        timestamp: Instant::now(),
                    },
                );
            }
        }
        for n in v["data"].as_array().into_iter().flatten() {
            let (Some(alias), Some(id)) = (n["alias"].as_str(), n["id"].as_u64()) else {
                continue;
            };
            if !n["title"].is_string()
                || !n["published_at"].is_string()
                || alias.is_empty()
                || !alias
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || b"_-".contains(&c))
            {
                continue;
            }
            let id = format!("article{id}");
            state
                .links
                .lock()
                .unwrap()
                .insert(id.clone(), format!("https://gta5rp.com/news/{alias}"));
            articles.insert(id.clone(),json!({"id":id,"title":n["title"],"date":n["published_at"],"image":n["img_link"],"large":n["game_img_link"]}));
        }
    }
    let news: Vec<_> = articles.values().collect();
    if project {
        ensure!(!news.is_empty(), "Новости недоступны");
        return Ok(json!({"project":news}));
    }
    ensure!(!list.is_empty(), "Нет серверов");
    *state.servers.lock().unwrap() = servers;
    Ok(json!({"list":list,"news":news}))
}
pub fn excerpt(state: &State, id: &str) -> Result<Value> {
    let url = state
        .links
        .lock()
        .unwrap()
        .get(id)
        .cloned()
        .context("Статья не найдена")?;
    ensure!(url.starts_with("https://gta5rp.com/news/"));
    ensure!(id.starts_with("article"));
    match live_article(&url, id) {
        Ok(data) => Ok(data),
        Err(error) => {
            if let Some(story) = cache::saved_article(&url) {
                Ok(
                    json!({"articleId":id, "lines":story.lines, "video":story.video, "savedStory":true}),
                )
            } else {
                Err(error)
            }
        }
    }
}

fn live_article(url: &str, id: &str) -> Result<Value> {
    let (lines, video) = article_content(url, cache::text)?;
    cache::save_article(url, &lines, video.as_deref());
    Ok(json!({"articleId":id,"lines":lines,"video":video}))
}

fn article_content(
    url: &str,
    load: impl FnOnce(&str) -> Result<String>,
) -> Result<(Vec<String>, Option<String>)> {
    let data = page(&load(url)?)?;
    let html = data
        .as_object()
        .context("Нет данных")?
        .values()
        .find_map(|x| x["text"].as_str())
        .unwrap_or_default();
    static BREAK: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new("(?i)</(?:p|li|h[1-6]|div)>|<br[^>]*>").expect("article line break pattern")
    });
    static TAG: LazyLock<Regex> =
        LazyLock::new(|| Regex::new("<[^>]*>").expect("article tag pattern"));
    let split = BREAK.replace_all(html, "\n");
    let clean = TAG.replace_all(&split, "");
    let lines: Vec<String> = html_escape::decode_html_entities(&clean)
        .lines()
        .map(|l| l.split_whitespace().collect::<Vec<_>>().join(" "))
        .filter(|x| !x.is_empty())
        .take(300)
        .collect();
    let video = youtube_id(html);
    ensure!(!lines.is_empty() || video.is_some(), "Нет публикации");
    Ok((lines, video.map(str::to_owned)))
}

fn youtube_id(html: &str) -> Option<&str> {
    static VIDEO: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r#"(?i)<iframe\b[^>]*?\ssrc\s*=\s*["'](?:https:)?//(?:www\.)?youtube(?:-nocookie)?\.com/embed/([A-Za-z0-9_-]{11})["'?#]"#).expect("video embed pattern")
    });
    Some(VIDEO.captures(html)?.get(1)?.as_str())
}

#[test]
fn extracts_only_youtube_embed_ids() {
    assert_eq!(
        youtube_id(r#"<iframe src="//www.youtube.com/embed/0gOSGfqpLfU"></iframe>"#),
        Some("0gOSGfqpLfU")
    );
    assert_eq!(
        youtube_id("<iframe src='https://youtube-nocookie.com/embed/123456789_-?start=5'>"),
        Some("123456789_-")
    );
    assert!(youtube_id("<iframe src='https://other.example/embed/12345678901'>").is_none());
    assert!(youtube_id("<iframe src='//youtube.com/embed/12345678901x'>").is_none());
}

fn patch(id: &str, date: &str, body: &str) -> Option<Value> {
    let stamp = time::OffsetDateTime::parse(date, &time::format_description::well_known::Rfc3339)
        .ok()?
        .to_offset(time::UtcOffset::from_hms(3, 0, 0).ok()?);
    let mut title = None;
    let mut lines = Vec::new();
    let mut heading = None;
    let mut count = 0;
    for raw in body.lines() {
        let line = raw
            .trim()
            .trim_start_matches(['-', '•', '●', '▪', '–', '—'])
            .trim();
        let plain = line.replace("**", "");
        let plain = plain.trim();
        if plain.is_empty() {
            continue;
        }
        if line.starts_with("**")
            && line.ends_with("**")
            && plain.chars().count() < 95
            && (plain.ends_with(':') || plain == "Обновления")
        {
            let label = plain.trim_end_matches(':').trim().to_owned();
            if !label.is_empty() {
                heading = Some(match heading.take() {
                    None => label,
                    Some(first) => format!("{first} · {label}"),
                });
            }
            continue;
        }
        if let Some(h) = heading.take() {
            lines.push(h)
        }
        if lines.is_empty() {
            lines.push("Изменения".into())
        }
        title.get_or_insert_with(|| plain.to_owned());
        count += 1;
        lines.push(format!("- {plain}"));
    }
    if let Some(last) = heading {
        if lines.is_empty() {
            lines.push("Изменения".into())
        }
        title.get_or_insert(last.clone());
        lines.push(format!("- {last}"));
        count += 1;
    }
    Some(
        json!({"id":format!("p-{id}"),"date":stamp.date().to_string(),"title":title?,"lines":lines,"count":count}),
    )
}

pub fn archive(html: &str) -> Result<Vec<Value>> {
    let mut raw = String::new();
    for piece in html.split("self.__next_f.push([1,").skip(1) {
        if let Some(Ok(chunk)) = serde_json::Deserializer::from_str(piece)
            .into_iter::<String>()
            .next()
        {
            raw.push_str(&chunk)
        }
    }
    let mut data = raw.as_str();
    let mut texts = HashMap::new();
    while let Some((id, part)) = data.split_once(':') {
        if let Some(block) = part.strip_prefix('T') {
            let (size, rest) = block.split_once(',').context("Длина записи")?;
            let len = usize::from_str_radix(size, 16)?;
            let (value, next) = rest.split_at_checked(len).context("Неполная запись")?;
            texts.insert(format!("${}", id), value);
            data = next;
            continue;
        }
        let (row, next) = part.split_once('\n').unwrap_or((part, ""));
        data = next;
        if let Some((_, array)) = row.split_once("\"entries\":") {
            let entries = serde_json::Deserializer::from_str(array)
                .into_iter::<Vec<Value>>()
                .next()
                .context("Нет записей")??;
            let mut seen = std::collections::HashSet::new();
            let mut out: Vec<_> = entries
                .iter()
                .filter_map(|x| {
                    let key = x["id"].as_str()?;
                    if key.len() != 24
                        || !key.bytes().all(|b| b.is_ascii_hexdigit())
                        || !seen.insert(key)
                    {
                        return None;
                    }
                    let body = x["content"].as_str()?;
                    let text = if body.starts_with('$') {
                        *texts.get(body)?
                    } else {
                        body
                    };
                    patch(key, x["createdAt"].as_str()?, text)
                })
                .collect();
            out.sort_by(|a, b| b["date"].as_str().cmp(&a["date"].as_str()));
            ensure!(!out.is_empty(), "Пустой журнал");
            return Ok(out);
        }
    }
    anyhow::bail!("Архив не найден")
}

pub fn blog(state: &State) -> Result<Value> {
    let html = cache::text(BLOG)?;
    let patches = archive(&html)?;
    let mut links = state.links.lock().unwrap();
    for p in &patches {
        if let Some(id) = p["id"].as_str() {
            links.insert(id.to_owned(), format!("{BLOG}#{id}"));
        }
    }
    Ok(json!({"patches":patches}))
}
