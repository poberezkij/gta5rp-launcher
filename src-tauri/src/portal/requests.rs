//! Short-lived sharing for the portal only. Nothing here can supply an
//! offline connection target or cache a failed result as a successful poll.
use super::{cache, ServerList, State};
use anyhow::{ensure, Context, Result};
use serde_json::Value;
use std::{
    collections::HashMap,
    sync::{Arc, Mutex, OnceLock, Weak},
    time::{Duration, Instant},
};

const REUSE: Duration = Duration::from_secs(3);
const MAX_SUMMARY: usize = 64 * 1024;
const HOME: &str = "https://gta5rp.com/";
const STATS: &str = "https://api.gta5rp.com/api/V2/servers/stats?v=2";
const BASELINE: usize = 8;
type Story = OnceLock<Option<Value>>;

#[derive(Default)]
pub struct Requests {
    servers: Mutex<Option<ServerResult>>,
    feeds: [Mutex<Option<Instant>>; 2],
    articles: Mutex<HashMap<String, Weak<Story>>>,
}

enum ServerResult {
    Fresh(RecentServers),
    Failed(Instant, &'static str),
}

// A request waiting for the same failed poll must retain the retry category.
#[derive(Debug)]
pub(super) struct SharedFailure(pub(super) &'static str);
impl std::fmt::Display for SharedFailure {
    fn fmt(&self, out: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        out.write_str("Обновление списка серверов не удалось")
    }
}

struct RecentServers {
    checked: Instant,
    generation: Instant,
    count: usize,
    payload: Vec<u8>,
}

impl RecentServers {
    fn matches(&self, state: &State, require_live: bool, requested: Instant) -> bool {
        if self.checked.elapsed() >= REUSE || (require_live && self.checked <= requested) {
            return false;
        }
        let current = state.servers.lock().unwrap();
        current.len() == self.count && current.values().all(|s| s.timestamp == self.generation)
    }
}

// A launch may join a request still in progress when the launch began.
// A prior completed poll never satisfies an explicit live address check.
fn server_list(
    state: &State,
    require_live: bool,
    load: impl FnOnce() -> Result<Value>,
) -> Result<Value> {
    let requested = Instant::now();
    let mut latest = state.portal.servers.lock().unwrap();
    match latest.as_ref() {
        Some(ServerResult::Fresh(recent)) if recent.matches(state, require_live, requested) => {
            return Ok(serde_json::from_slice(&recent.payload)?)
        }
        Some(ServerResult::Failed(finished, kind)) if *finished > requested => {
            return Err(anyhow::Error::msg(SharedFailure(kind)));
        }
        _ => {}
    }
    *latest = None;
    let value = load().inspect_err(|error| {
        state.servers.lock().unwrap().clear();
        *latest = Some(ServerResult::Failed(Instant::now(), super::issue(error)));
    })?;
    if let Some(payload) = cache::encode(&value, MAX_SUMMARY) {
        let endpoints = state.servers.lock().unwrap();
        if let Some(server) = endpoints.values().next() {
            *latest = Some(ServerResult::Fresh(RecentServers {
                checked: Instant::now(),
                generation: server.timestamp,
                count: endpoints.len(),
                payload,
            }));
        }
    }
    Ok(value)
}

fn server_document(url: &str) -> Result<String> {
    let (timeout, limit) = match url {
        HOME => (8, 12 * 1024 * 1024),
        STATS => (5, 256 * 1024),
        _ => anyhow::bail!("Неизвестный источник серверов"),
    };
    let response = crate::client()
        .get(url)
        .timeout(Duration::from_secs(timeout))
        .send()?
        .error_for_status()?;
    ensure!(response.url().as_str() == url, "Адрес источника изменился");
    let size = response.content_length();
    Ok(String::from_utf8(cache::bounded_with_size(
        response, limit, size,
    )?)?)
}

fn known_servers(state: &State) -> Vec<String> {
    let live = state.servers.lock().unwrap();
    if !live.is_empty() {
        return live.keys().cloned().collect();
    }
    drop(live);
    // Older launchers could cache truncated lists. Disk IDs are hints only.
    cache::saved_servers()
        .and_then(|saved| {
            let rows = saved["rows"]
                .as_array()
                .filter(|rows| rows.len() >= BASELINE)?;
            rows.iter()
                .map(|row| row["id"].as_str().map(str::to_owned))
                .collect()
        })
        .unwrap_or_default()
}

pub(crate) fn load_servers(
    state: &State,
    known: &[String],
    mut load: impl FnMut(&str) -> Result<String>,
) -> Result<Value> {
    let values = load(HOME)
        .and_then(|html| super::page(&html))
        .ok()
        .filter(Value::is_object)
        .unwrap_or_else(|| Value::Object(Default::default()));
    let complete = |candidate: &ServerList| {
        if known.is_empty() {
            candidate.rows.len() >= BASELINE
        } else {
            known.iter().all(|id| candidate.endpoints.contains_key(id))
        }
    };
    let home = ServerList::from_page(&values).ok();
    let servers = match home {
        Some(list) if complete(&list) => list,
        suspect => {
            let rows: Vec<Value> = serde_json::from_str(&load(STATS)?)?;
            let stats = ServerList::parse(&rows)?;
            // A smaller or reshuffled roster needs two matching live ID sets.
            // Never mix addresses from separate polls, snapshots or charts.
            let confirmed = suspect.is_some_and(|list| {
                list.rows.len() == stats.rows.len()
                    && list
                        .endpoints
                        .keys()
                        .all(|id| stats.endpoints.contains_key(id))
            });
            ensure!(
                complete(&stats) || confirmed,
                "Неполный список серверов GTA5RP"
            );
            stats
        }
    };
    super::publish(state, &values, Some(servers))
}

pub(super) fn servers(state: &State, require_live: bool) -> Result<Value> {
    server_list(state, require_live, || {
        let value = load_servers(state, &known_servers(state), server_document)?;
        cache::save_servers(&value["list"]);
        Ok(value)
    })
}

// refresh() already suppresses concurrent UI calls for each feed. Remember
// only the successful write time, never retain an entire blog in memory.
pub fn refresh(state: &State, key: &str) -> Result<Value> {
    let last = match key {
        "project" => &state.portal.feeds[0],
        "patches" => &state.portal.feeds[1],
        _ => return servers(state, false),
    };
    let recent = last.lock().unwrap().is_some_and(|at| at.elapsed() < REUSE);
    if recent {
        if let Some(data) = cache::read_feed(key, state, false) {
            return Ok(data);
        }
    }
    *last.lock().unwrap() = None;
    let data = if key == "project" {
        super::fetch(state, true)?
    } else {
        super::blog(state)?
    };
    if cache::save(key, &data, state) {
        *last.lock().unwrap() = Some(Instant::now());
    }
    Ok(data)
}

impl Requests {
    fn article(&self, url: &str) -> Arc<Story> {
        let mut active = self.articles.lock().unwrap();
        if let Some(slot) = active.get(url).and_then(Weak::upgrade) {
            return slot;
        }
        active.retain(|_, entry| entry.strong_count() > 0);
        let slot = Arc::new(Story::new());
        active.insert(url.to_owned(), Arc::downgrade(&slot));
        slot
    }

    pub(super) fn invalidate_articles(&self) {
        self.articles.lock().unwrap().clear();
    }

    pub(super) fn story(&self, url: &str, load: impl FnOnce() -> Option<Value>) -> Result<Value> {
        let slot = self.article(url);
        slot.get_or_init(load);
        let story = match Arc::try_unwrap(slot) {
            Ok(single) => single.into_inner().flatten(),
            Err(shared) => shared.get().and_then(Option::as_ref).cloned(),
        };
        story.context("Статья не найдена")
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::portal::Endpoint;
    use serde_json::json;

    fn roster(count: usize) -> Vec<Value> {
        (1..=count)
            .map(|id| {
                json!({
                    "id": id, "name": format!("Server {id}"), "status": true,
                    "host": format!("s{id}.gta5rp.com"), "port": 22005,
                    "players": 132, "max_players": 100
                })
            })
            .collect()
    }

    fn homepage(rows: &[Value]) -> String {
        let body = json!({"props":{"pageProps":{"values":{
            "dynamic-key":rows,
            "feed":{"data":[{"alias":"update","id":123,"title":"Новость","published_at":"2026-01-03"}]}
        }}}});
        format!(r#"<script id="__NEXT_DATA__">{body}</script>"#)
    }

    fn poll(state: &State, known: &[String], html: &str, stats: &[Value]) -> Result<Value> {
        server_list(state, true, || {
            load_servers(state, known, |url| match url {
                HOME => Ok(html.to_owned()),
                STATS => Ok(json!(stats).to_string()),
                _ => panic!("unexpected source"),
            })
        })
    }

    #[test]
    #[ignore = "Reads the public GTA5RP stats feed with the main page unavailable"]
    fn live_stats_without_html() -> Result<()> {
        let state = State::default();
        let data = load_servers(&state, &[], |url| match url {
            HOME => Ok("<html/>".into()),
            STATS => server_document(STATS),
            _ => panic!("unexpected source"),
        })?;
        let rows = data["list"].as_array().context("missing list")?;
        assert!(!rows.is_empty());
        assert_eq!(state.servers.lock().unwrap().len(), rows.len());
        assert!(rows
            .iter()
            .all(|row| row.get("host").is_none() && row.get("port").is_none()));
        Ok(())
    }

    #[test]
    fn complete_home_with_growth_does_not_query_stats() -> Result<()> {
        let state = State::default();
        let data = load_servers(&state, &[], |url| {
            assert_eq!(url, HOME);
            Ok(homepage(&roster(9)))
        })?;
        assert_eq!(data["list"].as_array().unwrap().len(), 9);
        assert_eq!(data["news"][0]["id"], "article123");
        Ok(())
    }

    #[test]
    fn incomplete_home_is_replaced_atomically_without_losing_news() -> Result<()> {
        let state = State::default();
        let mut bad = roster(9);
        bad[8]["port"] = json!(65536);
        let mut stats = roster(8);
        stats[0]["players"] = json!(42);
        for html in [homepage(&roster(4)), homepage(&bad)] {
            let data = poll(&state, &[], &html, &stats)?;
            assert_eq!(data["list"].as_array().unwrap().len(), 8);
            assert_eq!(data["list"][0]["players"], 42);
            assert_eq!(data["news"][0]["id"], "article123");
            assert_eq!(state.servers.lock().unwrap().len(), 8);
        }
        Ok(())
    }

    #[test]
    fn invalid_stats_clear_addresses_and_recovery_only_publishes_live_servers() -> Result<()> {
        let state = State::default();
        poll(&state, &[], &homepage(&roster(8)), &[])?;
        let known = known_servers(&state);
        let mut duplicate = roster(8);
        duplicate[7]["id"] = json!(1);
        let mut untrusted = roster(8);
        untrusted[3]["host"] = json!("s4.gta5rp.com.invalid");
        for broken in [roster(7), duplicate, untrusted] {
            assert!(poll(&state, &known, "<html/>", &broken).is_err());
            assert!(state.servers.lock().unwrap().is_empty());
            let data = poll(&state, &known, "<html/>", &roster(8))?;
            assert!(data.get("news").is_none());
            assert!(data["list"][0].get("host").is_none());
            let live = state.servers.lock().unwrap();
            let restored = &live["server4"];
            assert_eq!(restored.host, "s4.gta5rp.com");
            assert_eq!(restored.port, 22005);
            assert!(restored.online && restored.timestamp.elapsed().as_secs() < 120);
        }
        Ok(())
    }

    #[test]
    fn roster_changes_require_confirmation_when_known_ids_disappear() -> Result<()> {
        let state = State::default();
        poll(&state, &[], &homepage(&roster(9)), &[])?;
        let known = known_servers(&state);
        let html = homepage(&roster(8));
        let mut other = roster(8);
        other[0]["id"] = json!(10);
        assert!(poll(&state, &known, &html, &other).is_err());
        assert!(state.servers.lock().unwrap().is_empty());
        let mut confirmed = roster(8);
        confirmed.reverse();
        poll(&state, &known, &html, &confirmed)?;
        assert!(!state.servers.lock().unwrap().contains_key("server9"));
        Ok(())
    }

    fn sample(state: &State, players: u32) -> Value {
        state.servers.lock().unwrap().insert(
            "server1".into(),
            Endpoint {
                name: "Example".into(),
                host: "example.gta5rp.com".into(),
                port: 22005,
                online: true,
                timestamp: Instant::now(),
            },
        );
        json!({"list":[{"id":"server1","players":players}]})
    }

    #[test]
    fn only_a_matching_recent_poll_can_be_reused() -> Result<()> {
        let state = State::default();
        let data = server_list(&state, false, || Ok(sample(&state, 12)))?;
        assert_eq!(
            server_list(&state, false, || panic!("duplicate HTTP request"))?,
            data
        );
        // A separate launch check always asks for a fresh endpoint.
        let updated = server_list(&state, true, || Ok(sample(&state, 15)))?;
        assert_eq!(updated["list"][0]["players"], 15);
        state.servers.lock().unwrap().clear();
        let next = server_list(&state, false, || Ok(sample(&state, 19)))?;
        assert_eq!(next["list"][0]["players"], 19);
        Ok(())
    }

    #[test]
    fn expired_or_failed_polls_do_not_resurrect_stale_addresses() -> Result<()> {
        let state = State::default();
        server_list(&state, false, || Ok(sample(&state, 1)))?;
        if let Some(ServerResult::Fresh(entry)) = state.portal.servers.lock().unwrap().as_mut() {
            entry.checked -= REUSE;
        }
        assert!(server_list(&state, false, || anyhow::bail!("offline")).is_err());
        assert!(state.servers.lock().unwrap().is_empty());
        let next = server_list(&state, false, || Ok(sample(&state, 17)))?;
        assert_eq!(next["list"][0]["players"], 17);
        Ok(())
    }

    #[test]
    fn simultaneous_reads_share_an_article_but_retry_and_new_edits_reload() -> Result<()> {
        let requests = Requests::default();
        let first = requests.article("story");
        first.get_or_init(|| Some(json!({"lines":["old"]})));
        let reply = requests.story("story", || panic!("duplicate article request"))?;
        assert_eq!(reply["lines"][0], "old");
        requests.invalidate_articles();
        let next = requests.story("story", || Some(json!({"lines":["edited"]})))?;
        assert_eq!(next["lines"][0], "edited");
        assert!(requests.story("story", || None).is_err());
        assert!(requests
            .story("story", || Some(json!({"lines":["retry"]})))
            .is_ok());
        Ok(())
    }
}
