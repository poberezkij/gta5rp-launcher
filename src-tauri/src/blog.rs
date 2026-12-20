//! Send a lightweight Dev Blog index across WebView2. Keep the latest post inline
//! for the home page and the default open row. Older bodies stay local to Rust.
use crate::State;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::sync::Mutex;

#[derive(Default)]
pub(crate) struct Archive(Mutex<Snapshot>);

#[derive(Default)]
struct Snapshot {
    entries: HashMap<String, Body>,
    data: Vec<u8>,
}

struct Body {
    revision: String,
    range: std::ops::Range<usize>,
}

impl Archive {
    pub fn index(&self, mut feed: Value) -> Value {
        let fallback = feed.get("unavailable").is_some();
        let Some(rows) = feed.get_mut("patches").and_then(Value::as_array_mut) else {
            return feed;
        };
        if rows.is_empty() {
            return feed;
        }
        // On a failed refresh an existing view still needs its live revisions.
        // A reloaded view needs the disk index too. Send any differing cached
        // text inline to that view without invalidating the live snapshot.
        let prior = fallback
            .then(|| self.0.lock().unwrap())
            .filter(|s| !s.entries.is_empty());
        let mut next = Snapshot::default();
        let mut budget = 8 * 1024 * 1024;
        for row in rows.iter_mut().skip(1) {
            let Some(id) = row["id"].as_str().filter(|id| id.starts_with("p-")) else {
                continue;
            };
            let Some(lines) = row["lines"].as_array() else {
                continue;
            };
            let Some(bytes) = crate::cache::encode(lines, budget) else {
                continue;
            };
            budget -= bytes.len();
            let revision = format!("{:x}", Sha256::digest(&bytes));
            if let Some(snapshot) = &prior {
                if snapshot
                    .entries
                    .get(id)
                    .is_none_or(|body| body.revision != revision)
                {
                    continue;
                }
            } else {
                let start = next.data.len();
                next.data.extend_from_slice(&bytes);
                next.entries.insert(
                    id.to_owned(),
                    Body {
                        revision: revision.clone(),
                        range: start..next.data.len(),
                    },
                );
            }
            // The collapsed title distinguishes a single category from several.
            let headings: Vec<_> = lines
                .iter()
                .filter_map(Value::as_str)
                .filter(|s| !s.starts_with("- "))
                .take(2)
                .collect();
            row["lines"] = json!(headings);
            row["bodyRevision"] = Value::String(revision);
        }
        if prior.is_none() {
            *self.0.lock().unwrap() = next;
        }
        feed
    }

    fn read(&self, id: &str, revision: &str) -> Option<Vec<String>> {
        let archive = self.0.lock().ok()?;
        let body = archive.entries.get(id)?;
        if body.revision != revision {
            return None;
        }
        serde_json::from_slice(archive.data.get(body.range.clone())?).ok()
    }
}

#[tauri::command(async)]
pub(crate) fn blog_lines(
    state: tauri::State<'_, State>,
    id: String,
    revision: String,
) -> Result<Vec<String>, &'static str> {
    state
        .blog
        .read(&id, &revision)
        .ok_or("Запись изменилась. Обновите журнал.")
}

#[cfg(test)]
mod tests {
    use super::*;
    fn sample(text: &str) -> Value {
        json!({"patches":[
            {"id":"p-first","lines":["Новое", "- Первое"]},
            {"id":"p-old","lines":["Общее", "- Один", "Важное", text]}
        ]})
    }
    #[test]
    fn current_inline_other_bodies_on_demand_and_revision_checked() {
        let archive = Archive::default();
        let full = sample("- Два");
        let index = archive.index(full.clone());
        assert_eq!(index["patches"][0], full["patches"][0]);
        let old = &index["patches"][1];
        assert_eq!(old["lines"], json!(["Общее", "Важное"]));
        let rev = old["bodyRevision"].as_str().unwrap();
        assert_eq!(
            json!(archive.read("p-old", rev)),
            full["patches"][1]["lines"]
        );
        assert!(archive.read("other", rev).is_none());
        assert_eq!(archive.index(full), index);
        archive.index(sample("- Новая редакция"));
        assert!(archive.read("p-old", rev).is_none());
        archive.index(json!({"patches":[{"id":"p-first","lines":[]}]}));
        assert!(archive.0.lock().unwrap().entries.is_empty());
    }
    #[test]
    fn offline_start_can_expand_and_failed_refresh_preserves_current_bodies() {
        let archive = Archive::default();
        let mut cached = sample("- Старое");
        cached["unavailable"] = json!("patches");
        let initial = archive.index(cached.clone());
        assert_eq!(initial["patches"].as_array().unwrap().len(), 2);
        assert_eq!(archive.index(cached.clone()), initial);
        let fresh = archive.index(sample("- Обновлено"));
        let rev = fresh["patches"][1]["bodyRevision"].as_str().unwrap();
        let reload = archive.index(cached.clone());
        assert_eq!(reload["patches"], cached["patches"]);
        assert_eq!(
            archive.index(json!({"patches": [], "unavailable":"patches"}))["patches"],
            json!([])
        );
        assert_eq!(
            archive.read("p-old", rev).unwrap().last().unwrap(),
            "- Обновлено"
        );
    }
}
