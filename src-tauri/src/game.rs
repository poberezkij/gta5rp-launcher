use super::*;
use std::os::windows::ffi::OsStrExt;
use std::process::Command;
use windows_sys::Win32::{
    Foundation::*,
    Storage::FileSystem::*,
    System::{Diagnostics::ToolHelp::*, SystemInformation::*, Threading::*},
};
use winreg::{enums::*, RegKey};

const RAGE: &str = r"Software\RAGE-MP";
const RUN: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
const ENTRY: &str = "GTA5RP-Community-Launcher";
pub fn wide(s: impl AsRef<std::ffi::OsStr>) -> Vec<u16> {
    s.as_ref().encode_wide().chain([0]).collect()
}
fn reg(h: winreg::HKEY, path: &str, key: &str) -> Option<String> {
    RegKey::predef(h)
        .open_subkey(path)
        .ok()?
        .get_value(key)
        .ok()
}
fn local(p: &Path) -> bool {
    matches!(p.components().next(),Some(std::path::Component::Prefix(x)) if matches!(x.kind(),std::path::Prefix::Disk(_)))
        && p.is_absolute()
}
fn config(file: &str) -> Option<PathBuf> {
    fs::read_to_string(folder().join(file))
        .ok()
        .map(|s| PathBuf::from(s.trim()))
        .filter(|p| local(p))
}
fn valid(p: &Path, name: &str) -> bool {
    local(p) && p.file_name().is_some_and(|s| s.eq_ignore_ascii_case(name)) && p.is_file()
}
pub fn official() -> PathBuf {
    config("client.txt")
        .filter(|p| valid(p, "GTA5RPLauncher.exe"))
        .unwrap_or_else(|| PathBuf::from(r"C:\Program Files (x86)\GTA5RP\GTA5RPLauncher.exe"))
}
fn rage() -> Option<PathBuf> {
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
fn profit() -> Option<PathBuf> {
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
    dir: PathBuf,
    edition: &'static str,
    platform: String,
    active: bool,
}
fn edition(dir: &Path) -> Option<&'static str> {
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

pub struct Handle(pub HANDLE);
impl Drop for Handle {
    fn drop(&mut self) {
        unsafe {
            if !self.0.is_null() && self.0 != INVALID_HANDLE_VALUE {
                CloseHandle(self.0);
            }
        }
    }
}
pub fn processes() -> Result<(&'static str, bool)> {
    unsafe {
        let raw = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        ensure!(
            raw != INVALID_HANDLE_VALUE,
            "Не удалось получить состояние игры"
        );
        let handle = Handle(raw);
        let mut info: PROCESSENTRY32W = std::mem::zeroed();
        info.dwSize = std::mem::size_of_val(&info) as _;
        let mut more = Process32FirstW(handle.0, &mut info);
        ensure!(more != 0, "Не удалось прочитать список процессов");
        let mut game = "";
        let mut running = false;
        while more != 0 {
            let n = info
                .szExeFile
                .iter()
                .position(|v| *v == 0)
                .unwrap_or(info.szExeFile.len());
            let is = |name: &[u8]| {
                n == name.len()
                    && info.szExeFile[..n]
                        .iter()
                        .zip(name)
                        .all(|(&c, b)| u8::try_from(c).is_ok_and(|v| v.eq_ignore_ascii_case(b)))
            };
            if is(b"GTA5_Enhanced.exe") {
                game = "Enhanced"
            } else if game.is_empty() && is(b"GTA5.exe") {
                game = "Legacy"
            } else if is(b"ragemp_v.exe") {
                running = true
            }
            more = Process32NextW(handle.0, &mut info);
        }
        ensure!(
            GetLastError() == ERROR_NO_MORE_FILES,
            "Неполный список процессов"
        );
        Ok((game, running))
    }
}
pub fn game_status(state: &State) -> Result<Value> {
    let mut pending = state.pending.lock().unwrap();
    let game = processes()?.0;
    let timeout = game.is_empty()
        && pending
            .as_ref()
            .is_some_and(|(_, time)| time.elapsed().as_secs() >= 90);
    if timeout || !game.is_empty() {
        *pending = None
    }
    Ok(json!({"game":game,"pending":pending.as_ref().map(|(name,_)|name),"timedOut":timeout}))
}

fn spawn(exe: &Path) -> Result<()> {
    Command::new(exe)
        .current_dir(exe.parent().context("Нет папки")?)
        .spawn()?;
    Ok(())
}
fn transaction(
    key: &RegKey,
    values: &[(&str, String)],
    start: impl FnOnce() -> Result<()>,
) -> Result<()> {
    let old: Vec<_> = values
        .iter()
        .map(|(k, _)| match key.get_raw_value(k) {
            Ok(v) => Ok(Some(v)),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(e),
        })
        .collect::<std::io::Result<_>>()?;
    let mut written = 0;
    let result = (|| {
        for (k, v) in values {
            key.set_value(k, v)?;
            written += 1
        }
        start()
    })();
    if result.is_err() {
        let mut failed = false;
        for ((k, _), prior) in values.iter().zip(old).take(written).rev() {
            if let Some(v) = prior {
                failed |= key.set_raw_value(k, &v).is_err();
            } else if let Err(e) = key.delete_value(k) {
                failed |= e.kind() != std::io::ErrorKind::NotFound;
            }
        }
        ensure!(
            !failed,
            "Не удалось полностью восстановить настройки RAGE MP"
        );
    }
    result
}
fn settings(
    server: &portal::Endpoint,
    game: &Game,
    exe: &Path,
) -> Result<Vec<(&'static str, String)>> {
    ensure!(
        server.online
            && portal::valid_host(&server.host)
            && server.port > 0
            && server.timestamp.elapsed().as_secs() < 180,
        "Сервер недоступен. Обновите список."
    );
    let mut values = vec![
        ("launch.type", "connect".into()),
        ("launch.ip", server.host.clone()),
        ("launch.port", server.port.to_string()),
        ("launch.password", String::new()),
        (
            "rage_path",
            exe.parent()
                .context("Не найдена папка RAGE MP")?
                .display()
                .to_string(),
        ),
        ("game_v_path", game.dir.display().to_string()),
    ];
    if matches!(game.platform.as_str(), "steam" | "rgl" | "egs") {
        values.push(("type", game.platform.clone()))
    }
    Ok(values)
}
pub fn connect(state: &State, cmd: &str) -> Result<Value> {
    ensure!(!preview(), "Запуск отключён в предпросмотре");
    let (id, choice) = cmd.split_once(':').context("Выберите версию")?;
    let mut pending = state.pending.lock().unwrap();
    let gate = Handle(unsafe {
        CreateMutexW(
            std::ptr::null(),
            0,
            wide(r"Local\GTA5RP-Launcher-Connect").as_ptr(),
        )
    });
    ensure!(
        !gate.0.is_null()
            && matches!(
                unsafe { WaitForSingleObject(gate.0, 0) },
                WAIT_OBJECT_0 | WAIT_ABANDONED
            ),
        "Идёт запуск RAGE MP"
    );
    let result = (|| {
        let (playing, running) = processes()?;
        ensure!(
            playing.is_empty() && !running && pending.is_none(),
            "GTA V или RAGE MP уже запущены"
        );
        let game = scan()
            .into_iter()
            .find(|g| g.edition == choice)
            .context("Проверьте выбранную версию GTA V")?;
        let server = state
            .servers
            .lock()
            .unwrap()
            .get(id)
            .cloned()
            .context("Обновите список серверов")?;
        let exe = rage().context("Укажите ragemp_v.exe в настройках")?;
        let values = settings(&server, &game, &exe)?;
        let (key, _) = RegKey::predef(HKEY_CURRENT_USER).create_subkey(RAGE)?;
        transaction(&key, &values, || spawn(&exe))?;
        *pending = Some((server.name.clone(), Instant::now()));
        Ok(json!({"game":"","pending":server.name}))
    })();
    unsafe {
        ReleaseMutex(gate.0);
    }
    result
}

fn startup() -> Result<String> {
    Ok(format!("\"{}\" --tray", executable()?.display()))
}
pub fn desktop() -> Result<Value> {
    Ok(
        json!({"desktop":{"startup":reg(HKEY_CURRENT_USER,RUN,ENTRY).as_deref()==Some(&startup()?),"profit":profit()}}),
    )
}
pub fn system() -> Value {
    let mut ram = 0;
    let mut free = 0;
    let drive = folder().components().take(2).collect::<PathBuf>();
    unsafe {
        GetPhysicallyInstalledSystemMemory(&mut ram);
        GetDiskFreeSpaceExW(
            wide(&drive).as_ptr(),
            &mut free,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
        );
    }
    let cards:Vec<_>=(0..12).filter_map(|n|reg(HKEY_LOCAL_MACHINE,&format!(r"SYSTEM\CurrentControlSet\Control\Class\{{4d36e968-e325-11ce-bfc1-08002be10318}}\{n:04}"),"DriverDesc")).collect();
    let cpu = reg(
        HKEY_LOCAL_MACHINE,
        r"HARDWARE\DESCRIPTION\System\CentralProcessor\0",
        "ProcessorNameString",
    );
    json!({"system":{"games":scan(),"cpu":cpu,"ram":(ram+524288)>>20,"gpu":cards,"free":free>>30,"drive":drive,"ragePath":rage(),"official":official()}})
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

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rollback() {
        let root = RegKey::predef(HKEY_CURRENT_USER);
        let path = format!(r"Software\Orbit-Test-{}", uuid::Uuid::new_v4());
        let (key, _) = root.create_subkey(&path).unwrap();
        key.set_value("type", &123u32).unwrap();
        assert!(transaction(
            &key,
            &[("type", "steam".into()), ("launch.port", "22005".into())],
            || anyhow::bail!("test")
        )
        .is_err());
        assert_eq!(key.get_value::<u32, _>("type").unwrap(), 123);
        assert!(key.get_raw_value("launch.port").is_err());
        root.delete_subkey_all(&path).unwrap();
    }
    #[test]
    fn endpoints() {
        let mut s = portal::Endpoint {
            host: "mirror.gta5rp.com".into(),
            port: 22005,
            name: "Mirror".into(),
            online: true,
            timestamp: Instant::now(),
        };
        for edition in ["Legacy", "Enhanced"] {
            let game = Game {
                dir: PathBuf::from(edition),
                edition,
                platform: "steam".into(),
                active: false,
            };
            let vals = settings(&s, &game, Path::new(r"C:\RAGEMP\ragemp_v.exe")).unwrap();
            assert!(vals.contains(&("game_v_path", edition.to_string())));
            let mut expired = s.clone();
            expired.timestamp = Instant::now() - Duration::from_secs(181);
            assert!(settings(&expired, &game, Path::new("ragemp_v.exe")).is_err());
            let mut offline = s.clone();
            offline.online = false;
            assert!(settings(&offline, &game, Path::new("ragemp_v.exe")).is_err());
        }
        s.host = "other.example".into();
        assert!(!portal::valid_host(&s.host));
    }
}
