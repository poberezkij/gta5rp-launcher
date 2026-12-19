use crate::{game, Window};
use anyhow::{ensure, Context, Result};
use serde_json::Value;
use std::borrow::Cow;
use std::io::{Read, Seek, SeekFrom};
use std::{collections::HashMap, fs, sync::Mutex};
use tauri::{
    utils::assets::{AssetKey, AssetsIter, CspHash},
    Assets, Wry,
};

type Files = HashMap<String, Vec<u8>>;
static FILES: std::sync::LazyLock<Mutex<Files>> =
    std::sync::LazyLock::new(|| Mutex::new(read().unwrap_or_default()));
// Resolve the optional client's local artwork before starting the WebView message loop.
pub fn preload() {
    std::sync::LazyLock::force(&FILES);
}
pub fn reload(_: &Window) {
    let files = read().unwrap_or_default();
    *FILES.lock().unwrap() = files
}

pub struct Theme(pub Box<dyn Assets<Wry>>);
impl Assets<Wry> for Theme {
    fn get(&self, key: &AssetKey) -> Option<Cow<'_, [u8]>> {
        self.0.get(key).or_else(|| {
            FILES
                .lock()
                .unwrap()
                .get(key.as_ref().trim_start_matches('/'))
                .cloned()
                .map(Cow::Owned)
        })
    }
    fn iter(&self) -> Box<AssetsIter<'_>> {
        self.0.iter()
    }
    fn csp_hashes(&self, k: &AssetKey) -> Box<dyn Iterator<Item = CspHash<'_>> + '_> {
        self.0.csp_hashes(k)
    }
}
fn read() -> Result<Files> {
    let mut files = Files::new();
    let mut f = fs::File::open(
        game::official()
            .parent()
            .context("Нет клиента")?
            .join(r"gui\resources\app.asar"),
    )?;
    let mut header = [0u8; 16];
    f.read_exact(&mut header)?;
    let number = |i| u32::from_le_bytes(header[i..i + 4].try_into().unwrap()) as u64;
    let base = 8 + number(4);
    let len = number(12);
    let size = f.metadata()?.len();
    ensure!(number(0) == 4 && len <= 4194304 && base >= 16 + len && base <= size);
    let mut bytes = vec![0; len as usize];
    f.read_exact(&mut bytes)?;
    let tree: Value = serde_json::from_slice(&bytes)?;
    let root = tree
        .pointer("/files/.vite/files/renderer/files/main_window")
        .context("Не найдена тема")?;
    for name in [
        "logo.svg",
        "fonts/Gotham-Medium.woff2",
        "fonts/Gotham-Bold.woff2",
        "fonts/Gotham-Black.woff2",
    ] {
        let mut entry = root;
        for part in name.split('/') {
            entry = &entry["files"][part]
        }
        let (Some(offset), Some(n)) = (
            entry["offset"].as_str().and_then(|s| s.parse::<u64>().ok()),
            entry["size"].as_u64(),
        ) else {
            continue;
        };
        if !(1..=1048576).contains(&n) || offset > size - base || n > size - base - offset {
            continue;
        }
        f.seek(SeekFrom::Start(base + offset))?;
        let mut bytes = vec![0; n as usize];
        f.read_exact(&mut bytes)?;
        files.insert(name.into(), bytes);
    }
    if let Some(logo) = files
        .get("logo.svg")
        .and_then(|b| std::str::from_utf8(b).ok())
        .map(str::to_owned)
    {
        let letters =
            regex::Regex::new(r#"fill="url\(#[^"]+\)""#)?.replace_all(&logo, "fill=\"none\"");
        files.insert(
            "letters-light.svg".into(),
            letters.replace("#ECEDF0", "#20232B").into_bytes(),
        );
        files.insert("letters.svg".into(), letters.into_owned().into_bytes());
        files.insert(
            "logo-light.svg".into(),
            logo.replace("#ECEDF0", "#20232B").into_bytes(),
        );
        files.insert(
            "star.svg".into(),
            logo.replace("#ECEDF0", "none").into_bytes(),
        );
    }
    Ok(files)
}
