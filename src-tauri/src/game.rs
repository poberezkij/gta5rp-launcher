//! Game and RAGE MP selection, startup settings and desktop actions.
mod diagnostics;
mod hardware;
pub use windows::focus_rage;
mod launch;
mod library;
mod progress;
mod setup;
mod windows;
use crate::{executable, folder, platform::reg, preview, send, Window, VERSION};
use anyhow::{ensure, Result};
pub use hardware::system;
use launch::processes;
pub(crate) use launch::Pending;
pub use launch::{connect, game_status, reveal, stop_waiting, store_status};
pub use library::scan;
use library::{edition, local, rage, valid, Game};
use serde_json::{json, Value};
use std::fs;
use winreg::{enums::HKEY_CURRENT_USER, RegKey};
const RUN: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
const ENTRY: &str = "GTA5RP-Community-Launcher";
fn startup() -> Result<String> {
    Ok(format!("\"{}\" --tray", executable()?.display()))
}
pub fn desktop() -> Result<Value> {
    let enabled = reg(HKEY_CURRENT_USER, RUN, ENTRY).as_deref() == Some(&startup()?);
    Ok(json!({"desktop": {"startup": enabled}}))
}
pub fn editions(games: &[Game]) -> Vec<&'static str> {
    games.iter().map(|g| g.edition).collect()
}
pub(crate) fn running_pid() -> Result<u32> {
    Ok(processes()?.game)
}
pub(crate) fn busy(state: &crate::State, allowed_game: u32) -> Result<bool> {
    if state.pending.lock().unwrap().is_some() || setup::installing(state) {
        return Ok(true);
    }
    Ok(processes()?.blocks_update(allowed_game))
}
pub fn initial(games: &[Game]) -> Value {
    let active = games
        .iter()
        .find(|g| g.active)
        .map(|g| g.edition)
        .unwrap_or_default();
    let p = if preview() {
        Default::default()
    } else {
        processes().unwrap_or_default()
    };
    let client = rage();
    json!({"gameStarting":p.starting,"rageRunning":p.rage != 0,"rage":client.path().is_some(),
        "rageRepair":client.needs_repair(),"paths":{"ragePath":client.path()},
        "edition":active,"game":p.edition,"version":VERSION})
}

pub fn paths() -> Value {
    path_info(&scan(), &rage())
}

pub use diagnostics::checked_paths;

fn path_info(games: &[Game], client: &library::Rage) -> Value {
    json!({"games":games,"rage":client.path().is_some(),"rageRepair":client.needs_repair(),
        "paths":{"ragePath":client.path()}})
}

pub fn action(w: &Window, cmd: &str) -> Result<()> {
    ensure!(!preview(), "Предпросмотр");
    match cmd {
        "autoOn" | "autoOff" => {
            let (key, _) = RegKey::predef(HKEY_CURRENT_USER).create_subkey(RUN)?;
            if cmd == "autoOn" {
                key.set_value(ENTRY, &startup()?)?
            } else if reg(HKEY_CURRENT_USER, RUN, ENTRY) == Some(startup()?) {
                key.delete_value(ENTRY)?
            }
            send(w, desktop()?);
        }
        "pickGame" | "pickGame:Legacy" | "pickGame:Enhanced" => {
            let expected = cmd.strip_prefix("pickGame:");
            if let Some(dir) = rfd::FileDialog::new()
                .set_title(format!("Папка GTA V {}", expected.unwrap_or_default()))
                .pick_folder()
            {
                ensure!(local(&dir), "Выберите локальную папку GTA V");
                let version =
                    edition(&dir).ok_or_else(|| anyhow::anyhow!("В папке не найдена GTA V"))?;
                if let Some(name) = expected {
                    ensure!(
                        version == name,
                        "В этой папке GTA V {version}. Выберите папку GTA V {name}."
                    );
                }
                fs::write(
                    folder().join(library::game_config(version)),
                    dir.display().to_string(),
                )?;
                send(w, paths());
            }
        }
        "pickRage" => {
            let name = "ragemp_v.exe";
            if let Some(p) = rfd::FileDialog::new()
                .set_title(format!("Выберите {name}"))
                .add_filter(name, &["exe"])
                .pick_file()
            {
                ensure!(
                    valid(&p, name) && p.metadata()?.len() > 0,
                    "Выберите локальный {name}"
                );
                setup::Setup::existing(&p)?.lock()?;
                fs::write(folder().join("rage-client.txt"), p.display().to_string())?;
                send(w, paths());
            }
        }
        _ => anyhow::bail!("Неизвестная команда"),
    }
    Ok(())
}
