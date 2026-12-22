//! One pending launch in the same HKCU key. Never accept a key or value name from a journal.
use super::super::{
    library::{local, RAGE},
    processes::{named, visit_processes},
};
use crate::portal;
use anyhow::{ensure, Context, Result};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{io, path::Path};
use winreg::{
    enums::{HKEY_CURRENT_USER, KEY_QUERY_VALUE, KEY_SET_VALUE, REG_BINARY, REG_DWORD, REG_SZ},
    types::{FromRegValue, ToRegValue},
    RegKey, RegValue,
};

const JOURNAL: &str = "5RP-Launcher.Pending";
const FIELDS: [&str; 5] = [
    "launch2.ip",
    "launch2.port",
    "rage_path",
    "game_v_path",
    "type",
];
const INVALID: &str = "Не удалось проверить запись восстановления RAGE MP. Настройки не изменены.";
const CONFLICT: &str =
    "Настройки RAGE MP изменились. Проверьте выбранные папки и повторите запуск.";

pub(super) trait Store {
    fn read(&self, name: &str) -> io::Result<Option<RegValue>>;
    fn write(&self, name: &str, value: Option<&RegValue>) -> io::Result<()>;
}

impl Store for RegKey {
    fn read(&self, name: &str) -> io::Result<Option<RegValue>> {
        match self.get_raw_value(name) {
            Ok(value) => Ok(Some(value)),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(e),
        }
    }
    fn write(&self, name: &str, value: Option<&RegValue>) -> io::Result<()> {
        match value {
            Some(value) => self.set_raw_value(name, value),
            None => self.delete_value(name),
        }
    }
}

// Unknown raw data is usable for immediate rollback only. Do not copy it into the journal.
#[derive(Serialize, Deserialize)]
enum Prior {
    Missing,
    Text(String),
    Number(u32),
    Unsupported,
}

fn allowed(name: &str, s: &str) -> bool {
    if s.is_empty() {
        return true;
    }
    match name {
        "launch2.ip" => portal::valid_host(s),
        "launch2.port" => {
            s.len() <= 5 && s.bytes().all(|b| b.is_ascii_digit()) && s.parse::<u16>().is_ok()
        }
        "rage_path" | "game_v_path" => {
            s.len() <= 4096
                && local(Path::new(s))
                && !s.chars().any(char::is_control)
                && !s[2..].contains([':', '"', '*', '?', '<', '>', '|'])
                && !s.split(['\\', '/']).any(|part| matches!(part, "." | ".."))
        }
        "type" => matches!(s, "steam" | "egs" | "rgl"),
        _ => false,
    }
}

impl Prior {
    fn capture(name: &str, raw: Option<&RegValue>) -> Self {
        let Some(value) = raw else {
            return Self::Missing;
        };
        if value.vtype == REG_SZ && value.bytes.len() <= 8194 {
            if let Ok(text) = String::from_reg_value(value) {
                if allowed(name, &text) && text.to_reg_value() == *value {
                    return Self::Text(text);
                }
            }
        }
        if value.vtype == REG_DWORD && matches!(name, "type" | "launch2.port") {
            if let Ok(bytes) = value.bytes.as_slice().try_into() {
                return Self::Number(u32::from_le_bytes(bytes));
            }
        }
        Self::Unsupported
    }
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Change {
    before: Prior,
    // Only our canonical REG_SZ can match this fingerprint.
    expected: [u8; 32],
    #[serde(skip)]
    original: Option<RegValue>,
}

fn fingerprint(value: &RegValue) -> [u8; 32] {
    Sha256::digest(&value.bytes).into()
}

fn encode(changes: &[Change]) -> Result<RegValue> {
    let data = serde_json::to_vec(&(1u8, changes))?;
    let mut bytes = Sha256::digest(&data).to_vec();
    bytes.extend(data);
    Ok(RegValue {
        vtype: REG_BINARY,
        bytes,
    })
}

fn decode(value: &RegValue) -> Result<Vec<Change>> {
    ensure!(
        value.vtype == REG_BINARY && (33..=32768).contains(&value.bytes.len()),
        INVALID
    );
    let (checksum, data) = value.bytes.split_at(32);
    ensure!(checksum == &Sha256::digest(data)[..], INVALID);
    let (version, mut changes): (u8, Vec<Change>) =
        serde_json::from_slice(data).context(INVALID)?;
    ensure!(version == 1 && matches!(changes.len(), 4 | 5), INVALID);
    for (name, change) in FIELDS.into_iter().zip(&mut changes) {
        change.original = match &change.before {
            Prior::Missing | Prior::Unsupported => None,
            Prior::Text(s) if allowed(name, s) => Some(s.to_reg_value()),
            Prior::Number(n) if matches!(name, "type" | "launch2.port") => Some(n.to_reg_value()),
            _ => anyhow::bail!(INVALID),
        };
    }
    Ok(changes)
}

fn clear(key: &impl Store, marker: &RegValue) -> Result<()> {
    ensure!(key.read(JOURNAL)?.as_ref() == Some(marker), CONFLICT);
    key.write(JOURNAL, None)?;
    Ok(())
}

fn rollback(key: &impl Store, marker: &RegValue, changes: &[Change]) -> Result<()> {
    ensure!(key.read(JOURNAL)?.as_ref() == Some(marker), CONFLICT);
    let mut conflict = false;
    let mut failed = false;
    for (name, change) in FIELDS.into_iter().zip(changes).rev() {
        let Ok(current) = key.read(name) else {
            failed = true;
            continue;
        };
        if matches!(change.before, Prior::Unsupported) && change.original.is_none() {
            conflict = true;
            continue;
        }
        if current == change.original {
            continue;
        }
        if current
            .as_ref()
            .is_some_and(|v| v.vtype == REG_SZ && fingerprint(v) == change.expected)
        {
            failed |= key.write(name, change.original.as_ref()).is_err();
        } else {
            conflict = true;
        }
    }
    ensure!(
        !failed,
        "Не удалось полностью восстановить настройки RAGE MP"
    );
    clear(key, marker)?;
    ensure!(!conflict, CONFLICT);
    Ok(())
}

fn recover(key: &impl Store, ready: impl FnOnce() -> Result<()>) -> Result<()> {
    if let Some(marker) = key.read(JOURNAL)? {
        let changes = decode(&marker)?;
        ready()?;
        rollback(key, &marker, &changes)?;
    }
    Ok(())
}

pub(super) fn recover_previous_launch() -> Result<()> {
    let key = match RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey_with_flags(RAGE, KEY_QUERY_VALUE | KEY_SET_VALUE)
    {
        Ok(key) => key,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(()),
        Err(e) => return Err(e.into()),
    };
    recover(&key, || {
        // The installer handle is lost when a launcher exits during consent.
        let mut updating = false;
        visit_processes(|_, exe| updating |= named(exe, b"updater.exe"))?;
        ensure!(
            !updating,
            "Дождитесь завершения работы установщика перед восстановлением RAGE MP."
        );
        Ok(())
    })
}

pub(super) fn transaction(
    key: &impl Store,
    values: &[(&str, String)],
    start: impl FnOnce() -> Result<()>,
) -> Result<()> {
    ensure!(
        matches!(values.len(), 4 | 5)
            && values
                .iter()
                .map(|v| v.0)
                .eq(FIELDS.into_iter().take(values.len())),
        INVALID
    );
    let mut changes = Vec::new();
    for (name, value) in values {
        let original = key.read(name)?;
        changes.push(Change {
            before: Prior::capture(name, original.as_ref()),
            expected: fingerprint(&value.to_reg_value()),
            original,
        });
    }
    let marker = encode(&changes)?;
    ensure!(key.read(JOURNAL)?.is_none(), CONFLICT);
    key.write(JOURNAL, Some(&marker))?;
    let mut written = 0;
    let result = (|| {
        for ((name, value), change) in values.iter().zip(&changes) {
            ensure!(key.read(name)? == change.original, CONFLICT);
            key.write(name, Some(&value.to_reg_value()))?;
            written += 1;
        }
        start()
    })();
    if result.is_err() {
        rollback(key, &marker, &changes[..written])?;
    } else {
        // The installer has already started. Keep reporting its live process even if cleanup fails.
        let _ = clear(key, &marker);
    }
    result
}

#[cfg(test)]
mod tests;
