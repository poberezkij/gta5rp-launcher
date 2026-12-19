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
fn protocol_path(s: &str) -> Option<PathBuf> {
    let s = s.trim();
    let path = if let Some(inner) = s.strip_prefix('"') {
        inner.split_once('"')?.0
    } else {
        let end = s.to_ascii_lowercase().find(".exe")? + 4;
        &s[..end]
    };
    let path = PathBuf::from(path);
    local(&path).then_some(path)
}
fn steam_directory(manifest: &str) -> Option<&str> {
    let dir = manifest
        .lines()
        .find_map(|line| line.trim().strip_prefix("\"installdir\""))?
        .trim()
        .strip_prefix('"')?
        .strip_suffix('"')?;
    (!dir.is_empty() && !dir.contains(['\\', '/', ':', '"']) && dir != ".." && dir != ".")
        .then_some(dir)
}
fn candidates() -> impl Iterator<Item = PathBuf> {
    let protocol =
        reg(HKEY_CLASSES_ROOT, r"rage\shell\open\command", "").and_then(|s| protocol_path(&s));
    [
        config("rage-client.txt"),
        reg(HKEY_CURRENT_USER, RAGE, "rage_path").map(|s| PathBuf::from(s).join("ragemp_v.exe")),
        protocol,
        reg(HKEY_CURRENT_USER, RAGE, "rage_path").map(PathBuf::from),
        std::env::var_os("ProgramFiles").map(|d| PathBuf::from(d).join(r"RAGEMP\ragemp_v.exe")),
        std::env::var_os("LOCALAPPDATA")
            .map(|d| PathBuf::from(d).join(r"Programs\RAGEMP\ragemp_v.exe")),
        Some(r"C:\RAGEMP\ragemp_v.exe".into()),
    ]
    .into_iter()
    .flatten()
    .filter(|p| {
        local(p)
            && p.file_name()
                .is_some_and(|s| s.eq_ignore_ascii_case("ragemp_v.exe"))
    })
}

pub(super) fn rage() -> Option<PathBuf> {
    candidates().find(|p| p.is_file() && p.with_file_name("updater.exe").is_file())
}

// After a cancelled first install the updater and shared assets may already be present.
pub(super) fn incomplete() -> Option<PathBuf> {
    candidates().find(|p| p.with_file_name("updater.exe").is_file())
}
#[derive(Clone, serde::Serialize, Debug)]
pub struct Game {
    pub(super) dir: PathBuf,
    pub(super) edition: &'static str,
    pub(super) platform: String,
    pub(super) active: bool,
}
pub(super) fn edition(dir: &Path) -> Option<&'static str> {
    // The multiplayer directory also contains executables named like both game editions.
    if dir.join("ragemp_v.exe").is_file() || dir.join("multiplayer_g9.dll").is_file() {
        return None;
    }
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
            if !local(&l) {
                continue;
            }
            for app in [271590, 3240220] {
                let file = l.join(format!(r"steamapps\appmanifest_{app}.acf"));
                if file.metadata().is_ok_and(|m| m.len() <= 1_048_576) {
                    if let Ok(data) = fs::read_to_string(file) {
                        if let Some(dir) = steam_directory(&data) {
                            add(l.join(r"steamapps\common").join(dir), "steam");
                        }
                    }
                }
            }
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
            if let Some(item) = fs::read(file.path()).ok().and_then(|b| {
                serde_json::from_slice::<Value>(b.strip_prefix(&[0xef, 0xbb, 0xbf]).unwrap_or(&b))
                    .ok()
            }) {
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

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn protocol_handles_spaces_and_args() {
        for value in [
            r#""D:\My Games\ragemp_v.exe" "%1""#,
            r"D:\My Games\ragemp_v.exe %1",
        ] {
            assert_eq!(
                protocol_path(value),
                Some(PathBuf::from(r"D:\My Games\ragemp_v.exe"))
            );
        }
        assert!(protocol_path(r"\\host\ragemp_v.exe").is_none());
    }
    #[test]
    fn multiplayer_files_are_not_the_game() -> std::io::Result<()> {
        let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().simple().to_string());
        fs::create_dir(&dir)?;
        fs::write(dir.join("GTA5.exe"), [])?;
        assert_eq!(edition(&dir), Some("Legacy"));
        fs::write(dir.join("ragemp_v.exe"), [])?;
        assert_eq!(edition(&dir), None);
        fs::remove_file(dir.join("GTA5.exe"))?;
        fs::remove_file(dir.join("ragemp_v.exe"))?;
        fs::remove_dir(dir)
    }
    #[test]
    fn steam_manifest_accepts_only_directory_names() {
        assert_eq!(
            steam_directory(r#" "installdir"    "My GTA V""#),
            Some("My GTA V")
        );
        assert!(steam_directory(r#""installdir" "..\Other""#).is_none());
    }
}
