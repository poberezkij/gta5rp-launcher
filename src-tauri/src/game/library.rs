//! Discover local clients and installed editions without starting any process.
use crate::{folder, platform::reg};
use serde_json::Value;
use std::{
    fs,
    path::{Path, PathBuf},
};
use winreg::enums::{HKEY_CLASSES_ROOT, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
pub(super) const RAGE: &str = r"Software\RAGE-MP";
pub(super) fn local(p: &Path) -> bool {
    matches!(p.components().next(),Some(std::path::Component::Prefix(x)) if matches!(x.kind(),std::path::Prefix::Disk(_)))
        && p.is_absolute()
}
fn config(file: &str) -> Option<PathBuf> {
    fs::read_to_string(folder().join(file))
        .ok()
        .map(|s| PathBuf::from(s.trim()))
        .filter(|p| local(p))
}
pub(super) fn valid(p: &Path, name: &str) -> bool {
    local(p) && p.file_name().is_some_and(|s| s.eq_ignore_ascii_case(name)) && p.is_file()
}
pub fn official() -> PathBuf {
    config("client.txt")
        .filter(|p| valid(p, "GTA5RPLauncher.exe"))
        .unwrap_or_else(|| PathBuf::from(r"C:\Program Files (x86)\GTA5RP\GTA5RPLauncher.exe"))
}
pub(super) fn rage() -> Option<PathBuf> {
    let protocol = reg(HKEY_CLASSES_ROOT, r"rage\shell\open\command", "")
        .and_then(|s| s.split('"').nth(1).map(PathBuf::from));
    [
        config("rage-client.txt"),
        reg(HKEY_CURRENT_USER, RAGE, "rage_path").map(|s| PathBuf::from(s).join("ragemp_v.exe")),
        protocol,
        Some(r"C:\RAGEMP\ragemp_v.exe".into()),
    ]
    .into_iter()
    .flatten()
    .find(|p| valid(p, "ragemp_v.exe"))
}
pub(super) fn profit() -> Option<PathBuf> {
    [
        config("profit.txt"),
        Some(
            folder()
                .parent()?
                .join(r"Programs\GTA5RP Profit\GTA5RP Profit.exe"),
        ),
        Some(
            PathBuf::from(std::env::var_os("USERPROFILE")?)
                .join(r"Documents\ChatGPT\GTA5RP\Приложение\GTA5RP Profit.exe"),
        ),
    ]
    .into_iter()
    .flatten()
    .find(|p| valid(p, "GTA5RP Profit.exe"))
}
#[derive(Clone, serde::Serialize, Debug)]
pub struct Game {
    pub(super) dir: PathBuf,
    pub(super) edition: &'static str,
    pub(super) platform: String,
    pub(super) active: bool,
}
pub(super) fn edition(dir: &Path) -> Option<&'static str> {
    if dir.join("GTA5_Enhanced.exe").is_file() {
        Some("Enhanced")
    } else if dir.join("GTA5.exe").is_file() {
        Some("Legacy")
    } else {
        None
    }
}
pub fn scan() -> Vec<Game> {
    let mut games = vec![];
    let active = reg(HKEY_CURRENT_USER, RAGE, "game_v_path").unwrap_or_default();
    let mut add = |dir: PathBuf, platform: &str| {
        if !local(&dir) {
            return;
        }
        if let Some(edition) = edition(&dir) {
            let selected = dir
                .to_string_lossy()
                .trim_end_matches(['\\', '/'])
                .replace('/', r"\")
                .eq_ignore_ascii_case(&active.trim_end_matches(['\\', '/']).replace('/', r"\"));
            games.push(Game {
                dir,
                edition,
                platform: platform.into(),
                active: selected,
            });
        }
    };
    let names = [
        "Grand Theft Auto V",
        "Grand Theft Auto V Enhanced",
        "Grand Theft Auto V Legacy",
    ];
    if let Some(steam) =
        reg(HKEY_CURRENT_USER, r"Software\Valve\Steam", "SteamPath").or_else(|| {
            reg(
                HKEY_LOCAL_MACHINE,
                r"SOFTWARE\WOW6432Node\Valve\Steam",
                "InstallPath",
            )
        })
    {
        let mut libs = vec![PathBuf::from(steam)];
        if let Ok(vdf) = fs::read_to_string(libs[0].join(r"steamapps\libraryfolders.vdf")) {
            for m in regex::Regex::new(r#""path"\s*"([^"]+)""#)
                .unwrap()
                .captures_iter(&vdf)
            {
                libs.push(PathBuf::from(m[1].replace(r"\\", r"\")))
            }
        }
        libs.sort();
        libs.dedup();
        for l in libs {
            for n in names {
                add(l.join(r"steamapps\common").join(n), "steam")
            }
        }
    }
    let root =
        PathBuf::from(std::env::var_os("ProgramData").unwrap_or_else(|| r"C:\ProgramData".into()))
            .join(r"Epic\EpicGamesLauncher\Data\Manifests");
    for file in fs::read_dir(root).into_iter().flatten().flatten() {
        if file.path().extension().is_some_and(|x| x == "item")
            && file.metadata().is_ok_and(|m| m.len() <= 4_194_304)
        {
            if let Some(item) = fs::read(file.path())
                .ok()
                .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
            {
                if let Some(dir) = item["InstallLocation"].as_str() {
                    add(dir.into(), "egs")
                }
            }
        }
    }
    for hive in [r"SOFTWARE", r"SOFTWARE\WOW6432Node"] {
        for name in names {
            if let Some(dir) = reg(
                HKEY_LOCAL_MACHINE,
                &format!(r"{hive}\Rockstar Games\{name}"),
                "InstallFolder",
            ) {
                add(dir.into(), "rgl")
            }
        }
    }
    add(
        active.clone().into(),
        &reg(HKEY_CURRENT_USER, RAGE, "type").unwrap_or_default(),
    );
    let manual = config("game-directory.txt");
    if let Some(dir) = &manual {
        add(dir.clone(), "")
    }
    games.sort_by_key(|g| {
        (
            manual.as_ref() != Some(&g.dir),
            !g.active,
            std::cmp::Reverse(g.edition),
        )
    });
    let mut seen = std::collections::HashSet::new();
    games.retain(|g| seen.insert(g.edition));
    games.sort_by_key(|g| std::cmp::Reverse(g.edition));
    games
}
