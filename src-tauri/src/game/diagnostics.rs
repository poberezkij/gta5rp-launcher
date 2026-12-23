//! Read-only component checks. Never open a launcher or report private paths.
use super::library::{self, local, protocol_path, Game, Rage};
use crate::platform::reg;
use serde::Serialize;
use serde_json::{json, Value};
use std::{
    fs::File,
    io::{self, Read, Seek, SeekFrom},
    path::{Path, PathBuf},
};
use winreg::enums::{HKEY_CLASSES_ROOT, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};

// Prefer a working candidate to a stale registration or an inaccessible folder.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "lowercase")]
enum Check {
    #[default]
    Missing,
    Incomplete,
    Unknown,
    Ready,
}

fn io_status(error: io::Error) -> Check {
    match error.kind() {
        io::ErrorKind::NotFound => Check::Missing,
        io::ErrorKind::UnexpectedEof | io::ErrorKind::NotADirectory => Check::Incomplete,
        _ => Check::Unknown,
    }
}

// Read only the fixed DOS header and the PE signature. This identifies empty,
// truncated or misplaced files, not a verification of the full game archive.
fn executable(path: &Path) -> Check {
    if !local(path) {
        return Check::Unknown;
    }
    let mut file = match File::open(path) {
        Ok(file) => file,
        Err(error) if error.kind() == io::ErrorKind::PermissionDenied && path.is_dir() => {
            return Check::Incomplete
        }
        Err(error) => return io_status(error),
    };
    let mut header = [0; 64];
    if let Err(error) = file.read_exact(&mut header) {
        return io_status(error);
    }
    let offset = u32::from_le_bytes([header[60], header[61], header[62], header[63]]);
    if &header[..2] != b"MZ" || offset < 64 {
        return Check::Incomplete;
    }
    let mut signature = [0; 4];
    match file
        .seek(SeekFrom::Start(u64::from(offset)))
        .and_then(|_| file.read_exact(&mut signature))
    {
        Ok(()) if signature == *b"PE\0\0" => Check::Ready,
        Ok(()) => Check::Incomplete,
        Err(error) => io_status(error),
    }
}

fn store_name(platform: &str) -> &'static str {
    match platform {
        "steam" => "Steam",
        "egs" => "Epic",
        "rgl" => "Rockstar",
        _ => "Unknown",
    }
}

#[derive(Serialize)]
struct Edition {
    edition: &'static str,
    store: &'static str,
    status: Check,
}

impl Edition {
    fn new(edition: &'static str) -> Self {
        Self {
            edition,
            store: "Unknown",
            status: Check::Missing,
        }
    }

    fn exe(&self, dir: &Path) -> PathBuf {
        dir.join(if self.edition == "Enhanced" {
            "GTA5_Enhanced.exe"
        } else {
            "GTA5.exe"
        })
    }

    fn unresolved(&mut self, dir: &Path, platform: &str) {
        // A manifest, registered directory or saved selection alone is never
        // enough to report an installation. It might point at RAGE MP itself.
        let status = match executable(&self.exe(dir)) {
            Check::Unknown => Check::Unknown,
            _ => Check::Incomplete,
        };
        if status > self.status {
            self.status = status;
            self.store = store_name(platform);
        }
    }

    fn selected(&mut self, games: &[Game]) {
        if let Some(game) = games.iter().find(|g| g.edition == self.edition) {
            self.store = store_name(&game.platform);
            self.status = executable(&self.exe(&game.dir)).max(Check::Incomplete);
        }
    }
}

fn store(exe: &str, paths: impl IntoIterator<Item = Option<PathBuf>>) -> Check {
    let mut best = Check::Missing;
    for path in paths.into_iter().flatten() {
        if !local(&path)
            || !path
                .file_name()
                .is_some_and(|s| s.eq_ignore_ascii_case(exe))
        {
            continue;
        }
        let status = executable(&path);
        if status == Check::Ready {
            return status;
        }
        best = best.max(
            if status == Check::Missing && path.parent().is_some_and(Path::is_dir) {
                Check::Incomplete
            } else {
                status
            },
        );
    }
    best
}

fn store_status() -> Option<Value> {
    use super::processes::{named, visit_processes};
    let (mut steam, mut epic, mut rockstar) = (false, false, false);
    visit_processes(|pid, name| {
        if named(name, b"steam.exe") {
            steam = true;
        } else if named(name, b"EpicGamesLauncher.exe") {
            epic = true;
        } else if !rockstar && named(name, b"Launcher.exe") {
            rockstar = super::windows::image(pid).is_some_and(|path| {
                path.to_string_lossy()
                    .to_ascii_lowercase()
                    .ends_with(r"\rockstar games\launcher\launcher.exe")
            });
        }
    })
    .ok()?;
    Some(json!({"steam":steam, "egs":epic, "rgl":rockstar}))
}

fn stores() -> Value {
    let default =
        |env: &str, suffix: &str| std::env::var_os(env).map(|p| PathBuf::from(p).join(suffix));
    let protocol = |name| reg(HKEY_CLASSES_ROOT, name, "").and_then(|value| protocol_path(&value));
    let steam = store(
        "steam.exe",
        [
            reg(HKEY_CURRENT_USER, r"Software\Valve\Steam", "SteamExe").map(PathBuf::from),
            reg(HKEY_CURRENT_USER, r"Software\Valve\Steam", "SteamPath")
                .map(|p| PathBuf::from(p).join("steam.exe")),
            reg(
                HKEY_LOCAL_MACHINE,
                r"SOFTWARE\WOW6432Node\Valve\Steam",
                "InstallPath",
            )
            .map(|p| PathBuf::from(p).join("steam.exe")),
            protocol(r"steam\shell\open\command"),
            default("ProgramFiles(x86)", r"Steam\steam.exe"),
            default("ProgramFiles", r"Steam\steam.exe"),
        ],
    );
    let epic = store(
        "EpicGamesLauncher.exe",
        [
            protocol(r"com.epicgames.launcher\shell\open\command"),
            default(
                "ProgramFiles(x86)",
                r"Epic Games\Launcher\Portal\Binaries\Win64\EpicGamesLauncher.exe",
            ),
            default(
                "ProgramFiles(x86)",
                r"Epic Games\Launcher\Portal\Binaries\Win32\EpicGamesLauncher.exe",
            ),
            default(
                "ProgramFiles",
                r"Epic Games\Launcher\Portal\Binaries\Win64\EpicGamesLauncher.exe",
            ),
        ],
    );
    let rockstar = store(
        "Launcher.exe",
        [
            reg(
                HKEY_LOCAL_MACHINE,
                r"SOFTWARE\Rockstar Games\Launcher",
                "InstallFolder",
            )
            .map(|p| PathBuf::from(p).join("Launcher.exe")),
            reg(
                HKEY_LOCAL_MACHINE,
                r"SOFTWARE\WOW6432Node\Rockstar Games\Launcher",
                "InstallFolder",
            )
            .map(|p| PathBuf::from(p).join("Launcher.exe")),
            protocol(r"rockstargames\shell\open\command"),
            default("ProgramFiles", r"Rockstar Games\Launcher\Launcher.exe"),
            default("ProgramFiles(x86)", r"Rockstar Games\Launcher\Launcher.exe"),
        ],
    );
    json!([
        {"name":"Steam","status":steam},
        {"name":"Epic","status":epic},
        {"name":"Rockstar","status":rockstar}
    ])
}

fn multiplayer(candidates: &[PathBuf]) -> (Rage, (Check, Check)) {
    let mut inaccessible = Vec::new();
    let client = library::rage_from(candidates.iter().cloned(), |path| {
        inaccessible.push(path.to_owned())
    });
    // Successful discovery already verified the installer's exact hash and
    // length. Never claim an updater is trusted based only on its PE header.
    let status = match &client {
        Rage::Ready(path) | Rage::Resume(path) => (executable(path), Check::Ready),
        Rage::Repair | Rage::Missing => candidates
            .iter()
            .map(|path| {
                let updater = if inaccessible.contains(path) {
                    Check::Unknown
                } else {
                    match executable(&path.with_file_name("updater.exe")) {
                        Check::Ready => Check::Incomplete,
                        status => status,
                    }
                };
                (executable(path), updater)
            })
            // Keep each pair together, even across multiple stale installations.
            .max()
            .unwrap_or_default(),
    };
    (client, status)
}

pub fn checked_paths() -> Value {
    let mut editions = [Edition::new("Legacy"), Edition::new("Enhanced")];
    let games = library::scan_with(|dir, platform, version| {
        if let Some(game) = editions.iter_mut().find(|entry| entry.edition == version) {
            game.unresolved(dir, platform);
        }
    });
    for entry in &mut editions {
        entry.selected(&games);
    }
    let paths: Vec<_> = library::candidates().collect();
    let (client, (rage, updater)) = multiplayer(&paths);
    let mut data = super::path_info(&games, &client);
    data["stores"] = json!(store_status());
    data["gameDiagnostics"] = json!({
        "games":editions,
        "stores":stores(),
        "rage":rage,
        "updater":updater,
    });
    data
}

// A scan lists candidates by name. Recheck the selected file on the launch path.
pub(super) fn verify_game(game: &Game) -> anyhow::Result<()> {
    anyhow::ensure!(
        library::edition(&game.dir) == Some(game.edition)
            && executable(&Edition::new(game.edition).exe(&game.dir)) == Check::Ready,
        "Не удалось проверить файлы выбранной версии GTA V. Проверьте папку и целостность игры."
    );
    Ok(())
}

#[cfg(test)]
pub(super) fn game_fixture() -> [u8; 128] {
    let mut bytes = [0; 128];
    bytes[..2].copy_from_slice(b"MZ");
    bytes[60] = 72;
    bytes[72..76].copy_from_slice(b"PE\0\0");
    bytes
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    #[ignore = "Requires this Windows PC with Steam GTA V Legacy, Enhanced and RAGE MP"]
    fn installed_steam_and_rage_read_only() {
        check_installations(&["Legacy", "Enhanced"]);
    }

    #[test]
    #[ignore = "Requires Steam GTA V Legacy and RAGE MP"]
    fn installed_steam_and_rage_read_only_legacy() {
        check_installations(&["Legacy"]);
    }

    fn check_installations(required: &[&str]) {
        let data = checked_paths();
        let report = &data["gameDiagnostics"];
        let valid = |value: &Value| {
            matches!(
                value.as_str(),
                Some("ready" | "missing" | "unknown" | "incomplete")
            )
        };
        // Validate every key and value before printing. Never dump a malformed
        // response or the outer event, which contains local installation paths.
        assert!(report.as_object().is_some_and(|obj| obj.len() == 4));
        assert!(valid(&report["rage"]) && valid(&report["updater"]));
        let games = report["games"].as_array().expect("expected game array");
        assert_eq!(games.len(), 2);
        for (game, edition) in games.iter().zip(["Legacy", "Enhanced"]) {
            assert!(game.as_object().is_some_and(|obj| obj.len() == 3));
            assert!(game["edition"] == edition && valid(&game["status"]));
            assert!(matches!(
                game["store"].as_str(),
                Some("Steam" | "Epic" | "Rockstar" | "Unknown")
            ));
        }
        let stores = report["stores"].as_array().expect("expected store array");
        assert_eq!(stores.len(), 3);
        for (store, name) in stores.iter().zip(["Steam", "Epic", "Rockstar"]) {
            assert!(store.as_object().is_some_and(|obj| obj.len() == 2));
            assert!(store["name"] == name && valid(&store["status"]));
        }
        println!("{report}");
        for &edition in required {
            assert!(games.iter().any(|game| game["edition"] == edition
                && game["store"] == "Steam"
                && game["status"] == "ready"));
        }
        assert!(stores[0]["status"] == "ready");
        assert!(report["rage"] == "ready" && report["updater"] == "ready");
        assert!(
            data["rage"].as_bool() == Some(true) && data["rageRepair"].as_bool() == Some(false)
        );
    }

    fn folder() -> io::Result<PathBuf> {
        let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().simple().to_string());
        fs::create_dir(&dir)?;
        Ok(dir)
    }

    #[test]
    fn component_checks_distinguish_missing_invalid_and_unreadable() -> io::Result<()> {
        let dir = folder()?;
        let exe = dir.join("steam.exe");
        assert_eq!(executable(&exe), Check::Missing);
        assert_eq!(
            io_status(io::ErrorKind::PermissionDenied.into()),
            Check::Unknown
        );
        fs::write(&exe, b"MZ")?;
        assert_eq!(executable(&exe), Check::Incomplete);
        let mut bad = game_fixture();
        bad[60] = 210;
        fs::write(&exe, bad)?;
        assert_eq!(executable(&exe), Check::Incomplete);
        fs::write(&exe, game_fixture())?;
        assert_eq!(store("Launcher.exe", [Some(exe.clone())]), Check::Missing);
        assert_eq!(
            store(
                "steam.exe",
                [Some(dir.join("old/steam.exe")), Some(exe.clone())]
            ),
            Check::Ready
        );
        fs::remove_file(exe)?;
        fs::remove_dir(dir)
    }

    #[test]
    fn selected_edition_supersedes_stale_manifest_without_exposing_paths() -> io::Result<()> {
        let dir = folder()?;
        let mut edition = Edition::new("Legacy");
        edition.unresolved(&dir, "egs");
        assert_eq!(edition.status, Check::Incomplete);
        assert_eq!(edition.store, "Epic");
        fs::write(edition.exe(&dir), game_fixture())?;
        let games = [Game {
            dir: dir.clone(),
            edition: "Legacy",
            platform: "steam".to_owned(),
            active: false,
        }];
        edition.selected(&games);
        let mut enhanced = Edition::new("Enhanced");
        enhanced.selected(&games);
        assert_eq!(
            json!(edition),
            json!({"edition":"Legacy","store":"Steam","status":"ready"})
        );
        assert_eq!(
            json!(enhanced),
            json!({"edition":"Enhanced","store":"Unknown","status":"missing"})
        );
        assert_eq!(store_name("private data"), "Unknown");
        fs::remove_file(edition.exe(&dir))?;
        fs::remove_dir(dir)
    }

    #[test]
    fn manual_check_does_not_mix_clients_or_trust_unverified_updaters() -> io::Result<()> {
        let dir = folder()?;
        let other = folder()?;
        let client = dir.join("ragemp_v.exe");
        let updater = other.join("updater.exe");
        fs::write(&client, game_fixture())?;
        fs::write(&updater, game_fixture())?;
        let paths = [client.clone(), other.join("ragemp_v.exe")];
        let check = || multiplayer(&paths).1;
        assert_eq!(check(), (Check::Ready, Check::Missing));
        fs::remove_file(&client)?;
        assert_eq!(check(), (Check::Missing, Check::Incomplete));
        // A pending write permits a header read but conflicts with the
        // read-only lock needed for verification. That is not a bad digest.
        let writer = fs::OpenOptions::new().write(true).open(&updater)?;
        assert_eq!(check(), (Check::Missing, Check::Unknown));
        drop(writer);
        assert_eq!(fs::read(&updater)?, game_fixture());
        fs::remove_file(updater)?;
        fs::remove_dir(other)?;
        fs::remove_dir(dir)
    }
}
