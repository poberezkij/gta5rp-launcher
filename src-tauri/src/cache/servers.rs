//! Offline list for display only. Connection destinations always come from the live portal.
use super::{bounded, encode, put, root};
use serde::Deserialize;
use serde_json::{json, Value};
use std::fs;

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

#[derive(serde::Serialize, serde::Deserialize)]
struct Snapshot {
    rows: Vec<DisplayServer>,
    time: i64,
}

pub fn save_servers(list: &Value) {
    let Some(rows) = Vec::<DisplayServer>::deserialize(list)
        .ok()
        .and_then(display_servers)
    else {
        return;
    };
    let snapshot = Snapshot {
        rows,
        time: time::OffsetDateTime::now_utc().unix_timestamp(),
    };
    if let Some(bytes) = encode(&snapshot, 64 * 1024) {
        let _ = put(&root().join("servers.json"), &bytes);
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
    let Snapshot { rows, time } = serde_json::from_slice(bytes).ok()?;
    if !(1..=now).contains(&time) {
        return None;
    }
    let rows = display_servers(rows)?;
    Some(json!({"rows":rows,"time":time*1000}))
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
}
