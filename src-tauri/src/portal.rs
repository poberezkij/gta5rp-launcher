use crate::{cache, State};
use anyhow::{ensure, Context, Result};
use regex::Regex;
use serde_json::{json, Value};
use std::sync::LazyLock;
use std::{collections::HashMap, time::Instant};
const BLOG: &str = "https://wiki.gta5rp.com/dev-blog";
mod requests;
#[cfg(test)]
pub(crate) use requests::load_servers;
pub use requests::{refresh, Requests};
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
    if let Some(shared) = error.downcast_ref::<requests::SharedFailure>() {
        return shared.0;
    }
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
    static NEXT_TAG: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r#"(?i)<script(?:\s[^>]*)?\sid\s*=\s*(?:"__NEXT_DATA__"|'__NEXT_DATA__')[^>]*>"#)
            .expect("Next data script tag")
    });
    let json = html
        .split_once("<script id=\"__NEXT_DATA__\"")
        .and_then(|(_, s)| s.split_once('>'))
        .map(|(_, rest)| rest)
        .or_else(|| NEXT_TAG.find(html).map(|tag| &html[tag.end()..]))
        .and_then(|s| s.split_once("</script>"))
        .context("Формат портала изменился")?
        .0;
    // Skip unrelated Next.js page metadata instead of building a full JSON tree.
    #[derive(serde::Deserialize)]
    struct Page {
        props: Props,
    }
    #[derive(serde::Deserialize)]
    struct Props {
        #[serde(rename = "pageProps")]
        page: Payload,
    }
    #[derive(serde::Deserialize)]
    struct Payload {
        values: Value,
    }
    Ok(serde_json::from_str::<Page>(json)?.props.page.values)
}
pub fn fetch(state: &State, project: bool) -> Result<Value> {
    if project {
        parse_page(state, true, &cache::text("https://gta5rp.com/news")?)
    } else {
        requests::servers(state, true)
    }
}

struct ServerList {
    rows: Vec<Value>,
    endpoints: HashMap<String, Endpoint>,
}

impl ServerList {
    fn from_page(values: &Value) -> Result<Self> {
        let mut arrays = values
            .as_object()
            .context("Нет данных")?
            .values()
            .filter_map(Value::as_array)
            .filter(|items| items.iter().any(|row| row.get("host").is_some()));
        let rows = arrays.next().context("Нет списка серверов")?;
        ensure!(arrays.next().is_none(), "Неоднозначный список серверов");
        Self::parse(rows)
    }

    fn parse(rows: &[Value]) -> Result<Self> {
        use serde::Deserialize;
        #[derive(Deserialize)]
        struct Row<'a> {
            host: &'a str,
            port: u16,
            id: u32,
            name: &'a str,
            status: bool,
            players: u32,
            max_players: u32,
        }

        ensure!(
            (1..=128).contains(&rows.len()),
            "Некорректный список серверов"
        );
        let timestamp = Instant::now();
        let mut list = Vec::with_capacity(rows.len());
        let mut endpoints = HashMap::with_capacity(rows.len());
        for item in rows {
            let row = Row::deserialize(item)?;
            ensure!(
                valid_host(row.host)
                    && row.port != 0
                    && row.id <= 999_999
                    && !row.name.trim().is_empty()
                    && row.name.len() <= 128
                    && !row.name.chars().any(char::is_control),
                "Некорректная запись сервера"
            );
            let id = format!("server{}", row.id);
            let endpoint = Endpoint {
                host: row.host.into(),
                port: row.port,
                name: row.name.into(),
                online: row.status,
                timestamp,
            };
            ensure!(
                endpoints.insert(id.clone(), endpoint).is_none(),
                "Повторный ID сервера"
            );
            list.push(json!({
                "id": id, "name": row.name, "icon": item["ico"].as_str(),
                "players": row.players, "max": row.max_players, "online": row.status,
            }));
        }
        Ok(Self {
            rows: list,
            endpoints,
        })
    }
}

fn parse_page(state: &State, project: bool, html: &str) -> Result<Value> {
    let values = page(html)?;
    let servers = (!project)
        .then(|| ServerList::from_page(&values))
        .transpose()?;
    publish(state, &values, servers)
}

fn publish(state: &State, values: &Value, servers: Option<ServerList>) -> Result<Value> {
    let mut links = HashMap::new();
    let mut articles = serde_json::Map::new();
    for v in values.as_object().context("Нет данных")?.values() {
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
            links.insert(id.clone(), format!("https://gta5rp.com/news/{alias}"));
            articles.insert(id.clone(),json!({"id":id,"title":n["title"],"date":n["published_at"],"image":n["img_link"],"large":n["game_img_link"]}));
        }
    }
    let mut result = Value::Object(serde_json::Map::new());
    if let Some(servers) = servers {
        *state.servers.lock().unwrap() = servers.endpoints;
        result["list"] = Value::Array(servers.rows);
        if !articles.is_empty() {
            result["news"] = Value::Array(articles.into_values().collect());
        }
    } else {
        ensure!(!articles.is_empty(), "Новости недоступны");
        state.portal.invalidate_articles();
        result["project"] = Value::Array(articles.into_values().collect());
    }
    state.links.lock().unwrap().extend(links);
    Ok(result)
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
    let mut story = state
        .portal
        .story(&url, || match article_content(&url, cache::text) {
            Ok(article) => {
                cache::save_article(&url, &article);
                Some(story_data(article, false))
            }
            Err(_) => cache::saved_article(&url).map(|article| story_data(article, true)),
        })?;
    story["articleId"] = Value::String(id.to_owned());
    Ok(story)
}

fn story_data(article: cache::SavedArticle, saved: bool) -> Value {
    let mut data = json!({"video": article.video});
    if !article.more_videos.is_empty() {
        data["moreVideos"] =
            Value::Array(article.more_videos.into_iter().map(Value::String).collect());
    }
    // At the old cut-off a legacy cache entry may already be missing the ending.
    if article.truncated.unwrap_or(article.lines.len() == 300) {
        data["truncated"] = Value::Bool(true);
    }
    data["lines"] = Value::Array(article.lines.into_iter().map(Value::String).collect());
    if saved {
        data["savedStory"] = Value::Bool(true);
    }
    data
}

fn article_content(
    url: &str,
    load: impl FnOnce(&str) -> Result<String>,
) -> Result<cache::SavedArticle> {
    let mut data = page(&load(url)?)?;
    let html = data
        .as_object_mut()
        .context("Нет данных")?
        .values_mut()
        .find_map(|row| match row.get_mut("text")? {
            Value::String(text) => Some(std::mem::take(text)),
            _ => None,
        })
        .context("Нет публикации")?;
    drop(data);
    parse_article(&html)
}

fn parse_article(html: &str) -> Result<cache::SavedArticle> {
    static BREAK: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new("(?i)</(?:p|li|h[1-6]|div)>|<br[^>]*>").expect("article line break pattern")
    });
    static TAG: LazyLock<Regex> =
        LazyLock::new(|| Regex::new("<[^>]*>").expect("article tag pattern"));
    let split = BREAK.replace_all(html, "\n");
    let clean = TAG.replace_all(&split, "");
    let mut lines = Vec::new();
    let mut remaining = cache::MAX_ARTICLE_BYTES;
    let mut truncated = false;
    for line in html_escape::decode_html_entities(&clean).lines() {
        let mut text = String::new();
        let mut space = false;
        for ch in line.chars() {
            if ch.is_whitespace() || ch.is_control() {
                space = !text.is_empty();
                continue;
            }
            let size = ch.len_utf8() + usize::from(space);
            if size > remaining || lines.len() == cache::MAX_ARTICLE_LINES {
                truncated = true;
                break;
            }
            remaining -= size;
            if space {
                text.push(' ');
                space = false;
            }
            text.push(ch);
        }
        if !text.is_empty() {
            lines.push(text);
        }
        if truncated {
            break;
        }
    }
    static VIDEO: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r#"(?i)<iframe\b[^>]*?\ssrc\s*=\s*["'](?:https:)?//(?:www\.)?youtube(?:-nocookie)?\.com/embed/(?-i)([A-Za-z0-9_-]{11})["'?#]"#).expect("video embed pattern")
    });
    let mut ids = Vec::new();
    for captures in VIDEO.captures_iter(html) {
        let (_, [id]) = captures.extract();
        if ids.contains(&id) {
            continue;
        }
        if ids.len() == cache::MAX_ARTICLE_VIDEOS {
            truncated = true;
            break;
        }
        ids.push(id);
    }
    ensure!(!lines.is_empty() || !ids.is_empty(), "Нет публикации");
    let mut videos = ids.into_iter().map(str::to_owned);
    Ok(cache::SavedArticle {
        lines,
        video: videos.next(),
        more_videos: videos.collect(),
        truncated: Some(truncated),
    })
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
    let mut patch = json!({"id":format!("p-{id}"),"date":stamp.date().to_string(),"title":title?,"count":count});
    patch["lines"] = Value::Array(lines.into_iter().map(Value::String).collect());
    Some(patch)
}

fn flight_data(html: &str) -> String {
    let mut raw = String::new();
    for piece in html.split("self.__next_f.push([1,").skip(1) {
        if let Some(Ok(chunk)) = serde_json::Deserializer::from_str(piece)
            .into_iter::<String>()
            .next()
        {
            raw.push_str(&chunk)
        }
    }
    raw
}

#[cfg(test)]
fn archive(html: &str) -> Result<Vec<Value>> {
    archive_entries(&flight_data(html))
}

fn archive_entries(raw: &str) -> Result<Vec<Value>> {
    let mut data = raw;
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
                .into_iter()
                .filter_map(|x| {
                    let key = x["id"].as_str()?;
                    if key.len() != 24
                        || !key.bytes().all(|b| b.is_ascii_hexdigit())
                        || !seen.insert(key.to_owned())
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
    let raw = flight_data(&cache::text(BLOG)?);
    let patches = archive_entries(&raw)?;
    let mut links = state.links.lock().unwrap();
    for p in &patches {
        if let Some(id) = p["id"].as_str() {
            links.insert(id.to_owned(), format!("{BLOG}#{id}"));
        }
    }
    drop(links);
    let mut data = Value::Object(serde_json::Map::new());
    data["patches"] = Value::Array(patches);
    Ok(data)
}
