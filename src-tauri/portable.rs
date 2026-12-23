#![windows_subsystem = "windows"]
// Package the two DLLs required by the GNU Windows target as a single portable update.
use std::{
    env, fs,
    io::{self, Read, Write},
    os::windows::{ffi::OsStrExt, fs::OpenOptionsExt},
    path::Path,
};
#[path = "src/branding.rs"]
mod branding;
mod runtime_file;
type Module = *mut std::ffi::c_void;
#[link(name = "kernel32")]
extern "system" {
    fn SetEvent(handle: Module) -> i32;
    fn OpenEventW(access: u32, inherit: i32, name: *const u16) -> Module;
    fn WaitForSingleObject(handle: Module, ms: u32) -> u32;
    fn CloseHandle(handle: Module) -> i32;
    fn LoadLibraryExW(name: *const u16, file: Module, flags: u32) -> Module;
    fn GetProcAddress(module: Module, name: *const u8) -> *const std::ffi::c_void;
}
#[link(name = "user32")]
extern "system" {
    fn MessageBoxW(owner: Module, text: *const u16, title: *const u16, flags: u32) -> i32;
}
fn wide(s: impl AsRef<std::ffi::OsStr>) -> Vec<u16> {
    s.as_ref().encode_wide().chain([0]).collect()
}
fn materialize(path: &Path, bytes: &[u8]) -> io::Result<fs::File> {
    match verify_component(path, bytes) {
        Ok(file) => Ok(file),
        Err(e) if e.kind() == io::ErrorKind::InvalidData => {
            if !path.symlink_metadata()?.is_file() {
                return Err(e);
            }
            let bad = path.with_extension(format!("{}.damaged", std::process::id()));
            fs::rename(path, &bad)?;
            let result = verify_component(path, bytes);
            if result.is_ok() {
                let _ = fs::remove_file(bad);
            } else if !path.exists() {
                let _ = fs::rename(bad, path);
            }
            result
        }
        Err(e) => Err(e),
    }
}
fn verify_component(path: &Path, bytes: &[u8]) -> io::Result<fs::File> {
    if !path.exists() {
        runtime_file::extract(path, bytes)?;
    }
    let mut file = fs::OpenOptions::new().read(true).share_mode(1).open(path)?;
    let mut buf = [0; 65536];
    if file.metadata()?.len() != bytes.len() as u64 {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "Повреждён компонент лаунчера",
        ));
    }
    for part in bytes.chunks(buf.len()) {
        file.read_exact(&mut buf[..part.len()])?;
        if &buf[..part.len()] != part {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "Не совпадает содержимое компонента",
            ));
        }
    }
    Ok(file)
}
// A second shortcut click restores the running instance. External installers handle it in WPF.
fn wake_existing(test: bool) -> bool {
    let name = wide(format!(r"Local\GTA5RP-Community-{test}"));
    unsafe {
        let handle = OpenEventW(2, 0, name.as_ptr());
        if handle.is_null() {
            return false;
        }
        let signalled = SetEvent(handle) != 0;
        CloseHandle(handle);
        signalled
    }
}
fn valid_restart(arg: &str) -> bool {
    let Some(token) = arg.strip_prefix("--restart=") else {
        return false;
    };
    if token.len() != 32 || !token.bytes().all(|b| b.is_ascii_hexdigit()) {
        return false;
    }
    unsafe {
        let event = OpenEventW(0x100000, 0, wide(format!("GTA5RP-{token}")).as_ptr());
        if event.is_null() {
            return false;
        }
        let pending = WaitForSingleObject(event, 0) == 258;
        CloseHandle(event);
        pending
    }
}
// The pre-0.8.12 updater monitors its direct child until the GUI signals readiness.
fn setup() -> io::Result<bool> {
    use std::{os::windows::process::CommandExt, process::Command};
    let source = env::current_exe()?;
    let root =
        std::path::PathBuf::from(env::var_os("LOCALAPPDATA").ok_or(io::ErrorKind::NotFound)?)
            .join(r"Programs\GTA5RP Launcher");
    let target = root.join("GTA5RP-Launcher.exe");
    let restart = env::args().find(|a| valid_restart(a));
    let remove = env::args().any(|a| a == "--uninstall");
    let from_install = source.as_os_str().eq_ignore_ascii_case(target.as_os_str());
    let tray = env::args().any(|a| a == "--tray");
    let ordinary = !remove && restart.is_none();
    let interactive = ordinary && !from_install && !tray;
    if ordinary && !interactive && wake_existing(false) {
        return Ok(true);
    }
    if ordinary && from_install {
        return Ok(false);
    }
    let shell = std::path::PathBuf::from(env::var_os("SystemRoot").ok_or(io::ErrorKind::NotFound)?)
        .join(r"System32\WindowsPowerShell\v1.0\powershell.exe");
    let mut cmd = Command::new(shell);
    cmd.creation_flags(0x08000000)
        .current_dir(env::temp_dir())
        .env_remove("GTA5RP_REMOVE")
        .env("GTA5RP_RUNTIME", env!("RUNTIME_ID"))
        .env("GTA5RP_INSTALL_UI", include_str!("installer.xaml"))
        .env("GTA5RP_TERMS", include_str!("../ui/legal/terms.txt"))
        .env("GTA5RP_PRIVACY", include_str!("../ui/legal/privacy.txt"))
        .env("GTA5RP_RIGHTS", include_str!("../ui/legal/rights.txt"))
        .env(
            "GTA5RP_SETUP",
            if interactive { "interactive" } else { "quiet" },
        )
        .env("GTA5RP_SOURCE", &source)
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            include_str!("install.ps1"),
        ]);
    if remove {
        if from_install
            && unsafe {
                MessageBoxW(
                    std::ptr::null_mut(),
                    wide("Удалить лаунчер? Настройки и история сохранятся. Сначала закройте лаунчер в трее.").as_ptr(),
                    wide(branding::TITLE).as_ptr(),
                    36,
                )
            } == 6
        {
            cmd.env("GTA5RP_REMOVE", std::process::id().to_string())
                .spawn()?;
        }
        return Ok(true);
    }
    // Hold a read-only share on the exact multi-size ICO while setup copies it.
    // Avoid the Windows environment variable length limit and clean up on cancel.
    let icon_path = env::temp_dir().join(format!("5RP-Launcher-{}.ico", std::process::id()));
    cmd.env_remove("GTA5RP_ICON_FILE");
    let icon = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .share_mode(1)
        .open(&icon_path);
    if let Ok(mut file) = icon.as_ref() {
        if file.write_all(include_bytes!("../launcher.ico")).is_ok() {
            cmd.env("GTA5RP_ICON_FILE", &icon_path);
        }
    }
    let status = cmd.status();
    if let Ok(file) = icon {
        drop(file);
        let _ = fs::remove_file(icon_path);
    }
    let status = status?;
    if status.code() == Some(2) {
        return Ok(true);
    }
    if !status.success() {
        return Err(io::Error::other("Не удалось установить лаунчер в локальную папку программ. Проверьте доступ к папке и закройте запущенный лаунчер."));
    }
    if from_install {
        return Ok(false);
    }
    let mut installed = Command::new(target);
    installed.current_dir(root).args(restart.iter());
    if tray {
        installed.arg("--tray");
    }
    let mut child = installed.spawn()?;
    if let Some(token) = restart {
        let name = wide(format!("GTA5RP-{}", token.trim_start_matches("--restart=")));
        let event = unsafe { OpenEventW(0x100000, 0, name.as_ptr()) };
        if !event.is_null() {
            for _ in 0..90 {
                if unsafe { WaitForSingleObject(event, 500) } == 0 || child.try_wait()?.is_some() {
                    break;
                }
            }
            unsafe {
                CloseHandle(event);
            }
        }
    }
    Ok(true)
}
fn launch(measure: Option<std::time::Instant>) -> io::Result<()> {
    if env::args().any(|a| a == "--preview")
        && env::args().any(|a| a == "--test-instance")
        && wake_existing(true)
    {
        return Ok(());
    }
    // A recovery run must not install, uninstall or register this executable.
    if !env::args().any(|a| a == "--preview" || a == "--safe-mode") && setup()? {
        return Ok(());
    }
    let path =
        std::path::PathBuf::from(env::var_os("LOCALAPPDATA").ok_or(io::ErrorKind::NotFound)?)
            .join(r"GTA5RP Launcher\Runtime")
            .join(env!("RUNTIME_ID"));
    fs::create_dir_all(&path)?;
    let core = path.join("orbit_core.dll");
    let _loader = materialize(
        &path.join("WebView2Loader.dll"),
        include_bytes!(env!("LOADER_DLL")),
    )?;
    let _core = materialize(&core, include_bytes!(env!("CORE_DLL")))?;
    let prepared = measure.map(|start| start.elapsed());
    unsafe {
        // LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR | LOAD_LIBRARY_SEARCH_SYSTEM32
        let module = LoadLibraryExW(wide(&core).as_ptr(), std::ptr::null_mut(), 0x900);
        if module.is_null() {
            return Err(io::Error::last_os_error());
        }
        if let (Some(start), Some(prepare)) = (measure, prepared) {
            let load = start.elapsed() - prepare;
            // Report via the existing preview result, without disk I/O before the UI.
            env::set_var("GTA5RP_PREVIEW_PREPARE_MS", prepare.as_millis().to_string());
            env::set_var("GTA5RP_PREVIEW_LOAD_MS", load.as_millis().to_string());
        }
        let ptr = GetProcAddress(module, c"orbit_start".as_ptr().cast());
        if ptr.is_null() {
            return Err(io::Error::last_os_error());
        }
        let run: unsafe extern "system" fn() = std::mem::transmute(ptr);
        run();
    }
    Ok(())
}
fn main() {
    let mut measure = None;
    if env::args().any(|a| a == "--preview") {
        let start = std::time::Instant::now();
        let entry = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis();
        env::set_var("GTA5RP_PREVIEW_START", entry.to_string());
        if env::args().any(|a| a == "--startup-timing") {
            measure = Some(start);
        }
    }
    if let Err(error) = launch(measure) {
        if env::args().any(|a| a == "--preview") {
            let _ = fs::write("rust-preview.json", format!("Startup failed: {error}"));
            std::process::exit(1);
        }
        unsafe {
            MessageBoxW(
                std::ptr::null_mut(),
                wide(error.to_string()).as_ptr(),
                wide(branding::TITLE).as_ptr(),
                16,
            );
        }
        std::process::exit(1);
    }
}
