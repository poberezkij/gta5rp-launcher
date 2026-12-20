//! Game and RAGE MP selection, startup settings and desktop actions.
mod diagnostics;
mod hardware;
mod launch;
mod library;
mod processes;
mod session;
mod setup;
mod windows;
use crate::{executable, folder, platform::reg, preview, send, Window, VERSION};
use anyhow::{ensure, Result};
pub use hardware::system;
pub(crate) use launch::{connect, game_status, stop_waiting, LaunchRequest};
use library::{edition, local, rage, scan, valid, Game};
use processes::processes;
use serde_json::{json, Value};
pub(crate) use session::Session;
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
pub(crate) fn running_pid() -> Result<u32> {
    Ok(processes()?.game)
}
pub(crate) fn busy(state: &Session, allowed_game: u32) -> Result<bool> {
    if state.pending.lock().unwrap().is_some() || setup::installing(state) {
        return Ok(true);
    }
    Ok(processes()?.blocks_update(allowed_game))
}
impl session::Inventory {
    pub(crate) fn editions(&self) -> Vec<&'static str> {
        self.games.iter().map(|g| g.edition).collect()
    }

    pub(crate) fn has_rage(&self) -> bool {
        self.client.path().is_some()
    }

    pub(crate) fn initial(&self) -> Value {
        let active = self
            .games
            .iter()
            .find(|g| g.active)
            .map(|g| g.edition)
            .unwrap_or_default();
        // Process status belongs to the monitor. Discovery can outlive a game transition.
        json!({
            "rage":self.has_rage(),
            "rageRepair":self.client.needs_repair(),
            "paths":{"ragePath":self.client.path()},
            "edition":active,"version":VERSION
        })
    }

    pub(crate) fn paths(&self) -> Value {
        path_info(&self.games, &self.client)
    }
}

fn paths() -> Value {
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
