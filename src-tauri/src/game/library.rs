//! Discover RAGE MP and installed GTA V editions without starting any process.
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
pub(super) fn protocol_path(s: &str) -> Option<PathBuf> {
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
pub(super) fn candidates() -> impl Iterator<Item = PathBuf> {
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

pub(super) enum Rage {
    Ready(PathBuf),
    Resume(PathBuf),
    Repair,
    Missing,
}

impl Rage {
    pub fn path(&self) -> Option<&Path> {
        match self {
            Self::Ready(p) => Some(p),
            _ => None,
        }
    }

    pub fn needs_repair(&self) -> bool {
        matches!(self, Self::Repair)
    }
}

// A stale manual path or registry entry must not shadow a working installation.
fn discover(paths: impl Iterator<Item = PathBuf>, mut verified: impl FnMut(&Path) -> bool) -> Rage {
    let mut seen = std::collections::HashSet::new();
    let mut fallback = Rage::Missing;
    for client in paths {
        if !seen.insert(client.clone()) {
            continue;
        }
        let full = client.metadata().is_ok_and(|m| m.is_file() && m.len() > 0);
        let updater = client.with_file_name("updater.exe").is_file();
        if updater && verified(&client) {
            if full {
                return Rage::Ready(client);
            }
            if !matches!(fallback, Rage::Resume(_)) {
                fallback = Rage::Resume(client);
            }
        } else if (updater || full) && matches!(fallback, Rage::Missing) {
            fallback = Rage::Repair;
        }
    }
    fallback
}

pub(super) fn rage() -> Rage {
    rage_from(candidates(), |_| {})
}

pub(super) fn rage_from(
    paths: impl Iterator<Item = PathBuf>,
    mut inaccessible: impl FnMut(&Path),
) -> Rage {
    // Discovery is advisory. Setup rechecks and locks the file again at launch.
    discover(paths, |client| {
        let result = super::setup::Setup::existing(client).and_then(|s| s.lock());
        if result.as_ref().is_err_and(|e| e.is::<std::io::Error>()) {
            inaccessible(client);
        }
        result.is_ok()
    })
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
pub(super) fn game_config(edition: &str) -> &'static str {
    match edition {
        "Legacy" => "game-directory-legacy.txt",
        "Enhanced" => "game-directory-enhanced.txt",
        _ => unreachable!("only detected GTA V editions have a config"),
    }
}

pub fn scan() -> Vec<Game> {
    scan_with(|_, _, _| {})
}

// Only the explicit diagnostic command needs hints about broken installations.
pub(super) fn scan_with(mut unresolved: impl FnMut(&Path, &str, &'static str)) -> Vec<Game> {
    let mut games = vec![];
    let active = reg(HKEY_CURRENT_USER, RAGE, "game_v_path").unwrap_or_default();
    let mut manual = vec![];
    let mut add = |dir: PathBuf, platform: &str, expected: Option<&'static str>| {
        if !local(&dir) {
            return;
        }
        if let Some(edition) = edition(&dir) {
            if let Some(version) = expected.filter(|_| platform.is_empty()) {
                if version != edition {
                    unresolved(&dir, platform, version);
                    return;
                }
                manual.push(dir.clone());
            }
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
        } else if let Some(version) = expected {
            unresolved(&dir, platform, version);
        }
    };
    let names = [
        "Grand Theft Auto V",
        "Grand Theft Auto V Enhanced",
        "Grand Theft Auto V Legacy",
    ];
    if let Some(steam) = reg(HKEY_CURRENT_USER, r"Software\Valve\Steam", "SteamPath")
        .or_else(|| {
            reg(
                HKEY_LOCAL_MACHINE,
                r"SOFTWARE\WOW6432Node\Valve\Steam",
                "InstallPath",
            )
        })
        .map(PathBuf::from)
        .filter(|path| local(path))
    {
        let mut libs = vec![steam];
        if let Ok(vdf) = fs::read_to_string(libs[0].join(r"steamapps\libraryfolders.vdf")) {
            static PATH: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| {
                regex::Regex::new(r#""path"\s*"([^"]+)""#).expect("Steam library path pattern")
            });
            for m in PATH.captures_iter(&vdf) {
                libs.push(PathBuf::from(m[1].replace(r"\\", r"\")))
            }
        }
        libs.sort();
        libs.dedup();
        for l in libs {
            if !local(&l) {
                continue;
            }
            for (app, version) in [(271590, "Legacy"), (3240220, "Enhanced")] {
                let file = l.join(format!(r"steamapps\appmanifest_{app}.acf"));
                if file.metadata().is_ok_and(|m| m.len() <= 1_048_576) {
                    if let Ok(data) = fs::read_to_string(file) {
                        if let Some(dir) = steam_directory(&data) {
                            add(
                                l.join(r"steamapps\common").join(dir),
                                "steam",
                                Some(version),
                            );
                        }
                    }
                }
            }
            for n in names {
                add(l.join(r"steamapps\common").join(n), "steam", None)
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
                    let version = match item["LaunchExecutable"].as_str() {
                        Some("GTA5_Enhanced.exe") => Some("Enhanced"),
                        Some("GTA5.exe") => Some("Legacy"),
                        _ => None,
                    };
                    add(dir.into(), "egs", version)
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
                let version = if name.ends_with("Enhanced") {
                    "Enhanced"
                } else {
                    "Legacy"
                };
                add(dir.into(), "rgl", Some(version))
            }
        }
    }
    add(
        active.clone().into(),
        &reg(HKEY_CURRENT_USER, RAGE, "type").unwrap_or_default(),
        None,
    );
    for version in ["Legacy", "Enhanced"] {
        if let Some(dir) = config(game_config(version)) {
            add(dir, "", Some(version));
        }
    }
    // Keep the pre-0.8.68 manual path as a fallback for either edition.
    if let Some(dir) = config("game-directory.txt") {
        add(dir.clone(), "", None);
        manual.push(dir);
    }
    games.sort_by_key(|g| {
        (
            manual
                .iter()
                .position(|p| p == &g.dir)
                .unwrap_or(usize::MAX),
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
    fn discovery_skips_old_installers_and_prefers_a_complete_verified_client() -> std::io::Result<()>
    {
        let root = std::env::temp_dir().join(uuid::Uuid::new_v4().simple().to_string());
        fs::create_dir(&root)?;
        let old = root.join("ragemp_v.exe");
        let updater = root.join("updater.exe");
        fs::write(&updater, b"old")?;
        let verify = |p: &Path| {
            super::super::setup::Setup::existing(p)
                .and_then(|s| s.lock())
                .is_ok()
        };
        assert!(discover([old.clone()].into_iter(), verify).needs_repair());
        fs::write(&old, b"old client")?;
        assert!(discover([old.clone()].into_iter(), verify).needs_repair());
        let good = root.join("second").join("ragemp_v.exe");
        fs::create_dir(good.parent().unwrap())?;
        fs::write(good.with_file_name("updater.exe"), b"fixture")?;
        let scan = || discover([old.clone(), good.clone()].into_iter(), |p| p == good);
        assert!(matches!(scan(), Rage::Resume(p) if p == good));
        fs::write(&good, b"client")?;
        assert_eq!(scan().path(), Some(good.as_path()));
        fs::remove_file(&old)?;
        assert_eq!(
            discover([old, good.clone()].into_iter(), |_| true).path(),
            Some(good.as_path())
        );
        assert_eq!(fs::read(&updater)?, b"old");
        fs::remove_file(updater)?;
        fs::remove_file(good.with_file_name("updater.exe"))?;
        fs::remove_file(&good)?;
        fs::remove_dir(good.parent().unwrap())?;
        fs::remove_dir(root)
    }

    #[test]
    fn manual_game_directories_are_independent() {
        assert_ne!(game_config("Legacy"), game_config("Enhanced"));
    }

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
