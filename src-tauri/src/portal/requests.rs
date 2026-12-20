//! Short-lived sharing for the portal only. Nothing here can supply an
//! offline connection target or cache a failed result as a successful poll.
use super::{cache, parse_page, State};
use anyhow::{Context, Result};
use serde_json::Value;
use std::{
    collections::HashMap,
    sync::{Arc, Mutex, OnceLock, Weak},
    time::{Duration, Instant},
};

const REUSE: Duration = Duration::from_secs(3);
const MAX_SUMMARY: usize = 64 * 1024;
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

pub(super) fn servers(state: &State, require_live: bool) -> Result<Value> {
    server_list(state, require_live, || {
        let value = parse_page(state, false, &cache::text("https://gta5rp.com")?)?;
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
