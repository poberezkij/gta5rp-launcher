//! Optional chart history. Never use this data for game connections.
use crate::{client, State, Window};
use anyhow::{ensure, Result};
use serde::{Deserialize, Serialize};
use std::{io::Read, sync::atomic::Ordering, time::Duration};
use tauri::Manager;
use time::{format_description::well_known::Rfc3339, OffsetDateTime};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Response {
    server: Server,
    chart_data: Vec<Reading>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Server {
    server_id: u32,
    name: String,
}

#[derive(Deserialize)]
struct Reading {
    timestamp: String,
    players: Option<u32>,
}

#[derive(Serialize, Debug)]
pub struct Sample {
    time: i64,
    players: u32,
}

fn parse(body: &[u8], id: u32, name: &str) -> Result<Vec<Sample>> {
    let data: Response = serde_json::from_slice(body)?;
    ensure!(data.server.server_id == id && data.server.name.eq_ignore_ascii_case(name));
    ensure!(data.chart_data.len() <= 4096);
    let mut samples: Vec<_> = data
        .chart_data
        .into_iter()
        .filter_map(|row| {
            let at = OffsetDateTime::parse(&row.timestamp, &Rfc3339).ok()?;
            Some(Sample {
                time: (at.unix_timestamp_nanos() / 1_000_000) as i64,
                players: row.players.filter(|&n| n <= 1_000_000)?,
            })
        })
        .collect();
    samples.sort_by_key(|row| row.time);
    samples.dedup_by_key(|row| row.time);
    ensure!(!samples.is_empty());
    Ok(samples)
}

fn fetch(id: u32, name: &str, range: &str) -> Result<Vec<Sample>> {
    ensure!(matches!(range, "24h" | "7d" | "30d"));
    let url = format!("https://gta5masterlist.ru/api/servers/gta5rp/{id}?range={range}");
    let res = client()
        .get(&url)
        .timeout(Duration::from_secs(8))
        .send()?
        .error_for_status()?;
    ensure!(res.url().as_str() == url);
    let mut body = Vec::new();
    res.take(512 * 1024 + 1).read_to_end(&mut body)?;
    ensure!(body.len() <= 512 * 1024);
    parse(&body, id, name)
}

#[tauri::command]
pub async fn population(
    window: Window,
    server: String,
    range: String,
) -> Result<Vec<Sample>, String> {
    if crate::safe_mode() {
        return Err("Сеть недоступна в безопасном режиме".into());
    }
    let state = window.state::<State>();
    if window.label() != "main" || !state.accepted.load(Ordering::Acquire) {
        return Err("Недоступно до принятия соглашения".into());
    }
    let id = server
        .strip_prefix("server")
        .and_then(|n| n.parse::<u32>().ok())
        .ok_or("Некорректный номер сервера")?;
    let name = state
        .servers
        .lock()
        .unwrap()
        .get(&server)
        .map(|s| s.name.clone())
        .ok_or("Неизвестный сервер")?;
    tauri::async_runtime::spawn_blocking(move || fetch(id, &name, &range))
        .await
        .map_err(|_| "Не удалось получить график")?
        .map_err(|_| "История онлайна недоступна".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_server_and_normalizes_readings() {
        let body = br#"{"server":{"serverId":26,"name":"Mirror"},"chartData":[
            {"timestamp":"2026-01-01T04:00:00+03:00","players":3900},
            {"timestamp":"2026-01-01T00:00:00.000Z","players":0},
            {"timestamp":"2026-01-01T00:00:00Z","players":0},
            {"timestamp":"2026-01-01T01:15:00Z","players":null},
            {"timestamp":"bad","players":40}]}"#;
        assert!(parse(body, 9, "Mirror").is_err());
        assert!(parse(body, 26, "Eclipse").is_err());
        let points = parse(body, 26, "Mirror").unwrap();
        assert_eq!(points.len(), 2);
        assert_eq!(points[0].players, 0);
        assert_eq!(points[1].players, 3900);
        assert_eq!(points[1].time - points[0].time, 3_600_000);
        assert!(fetch(26, "Mirror", "invalid").is_err());
    }
}
