//! Client selection, startup settings and desktop actions.
mod close;
mod hardware;
pub use close::request as request_close;
mod launch;
mod library;
use crate::{executable, folder, platform::reg, preview, send, theme, Window, VERSION};
use anyhow::{ensure, Context, Result};
pub use hardware::system;
pub use launch::{connect, game_status};
use launch::{processes, spawn};
use library::{edition, local, profit, rage, valid, Game};
pub use library::{official, scan};
use serde_json::{json, Value};
use std::fs;
use winreg::{enums::HKEY_CURRENT_USER, RegKey};
const RUN: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
const ENTRY: &str = "GTA5RP-Community-Launcher";
fn startup() -> Result<String> {
    Ok(format!("\"{}\" --tray", executable()?.display()))
}
pub fn desktop() -> Result<Value> {
    Ok(
        json!({"desktop":{"startup":reg(HKEY_CURRENT_USER,RUN,ENTRY).as_deref()==Some(&startup()?),"profit":profit()}}),
    )
}
pub fn initial(games: &[Game]) -> Value {
    let active = games
        .iter()
        .find(|g| g.active)
        .map(|g| g.edition)
        .unwrap_or_default();
    json!({"official":official().is_file(),"rage":rage().is_some(),"edition":active,"game":processes().unwrap_or_default().0,"version":VERSION})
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
        "official" => {
            let exe = official();
            ensure!(
                valid(&exe, "GTA5RPLauncher.exe"),
                "Укажите GTA5RPLauncher.exe"
            );
            spawn(&exe)?;
            send(
                w,
                json!({"started":"Выберите сервер в официальном клиенте."}),
            );
        }
        "pickGame" => {
            if let Some(dir) = rfd::FileDialog::new()
                .set_title("Папка GTA V")
                .pick_folder()
            {
                ensure!(
                    local(&dir) && edition(&dir).is_some(),
                    "В локальной папке не найдена GTA V"
                );
                fs::write(
                    folder().join("game-directory.txt"),
                    dir.display().to_string(),
                )?;
                send(w, json!({"games":scan()}));
            }
        }
        "profit" if profit().is_some() => spawn(&profit().context("Не найден Profit")?)?,
        "pickRage" | "pickProfit" | "profit" | "choose" => {
            let (file, name) = match cmd {
                "pickRage" => ("rage-client.txt", "ragemp_v.exe"),
                "choose" => ("client.txt", "GTA5RPLauncher.exe"),
                _ => ("profit.txt", "GTA5RP Profit.exe"),
            };
            if let Some(p) = rfd::FileDialog::new()
                .set_title(format!("Выберите {name}"))
                .add_filter(name, &["exe"])
                .pick_file()
            {
                ensure!(valid(&p, name), "Выберите локальный {name}");
                fs::write(folder().join(file), p.display().to_string())?;
                if cmd == "choose" {
                    theme::reload(w);
                    w.reload()?
                } else {
                    send(w, initial(&scan()));
                    send(w, system());
                    send(w, desktop()?);
                    if cmd == "profit" {
                        spawn(&p)?
                    }
                }
            }
        }
        _ => anyhow::bail!("Неизвестная команда"),
    }
    Ok(())
}
