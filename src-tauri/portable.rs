#![windows_subsystem = "windows"]
// Package the two DLLs required by the GNU Windows target as a single portable update.
use std::{
    env, fs,
    io::{self, Read, Write},
    os::windows::{ffi::OsStrExt, fs::OpenOptionsExt},
    path::Path,
};
type Module = *mut std::ffi::c_void;
#[link(name = "kernel32")]
extern "system" {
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
    if !path.exists() {
        let temp = path.with_extension(format!("{}.tmp", std::process::id()));
        let mut writer = fs::OpenOptions::new()
            .create_new(true)
            .write(true)
            .open(&temp)?;
        writer.write_all(bytes)?;
        drop(writer);
        if let Err(e) = fs::rename(&temp, path) {
            let _ = fs::remove_file(temp);
            if !path.exists() {
                return Err(e);
            }
        }
    }
    let mut file = fs::OpenOptions::new().read(true).share_mode(1).open(path)?;
    let mut buf = [0; 65536];
    if file.metadata()?.len() != bytes.len() as u64 {
        return Err(io::Error::other("Повреждён компонент лаунчера"));
    }
    for part in bytes.chunks(buf.len()) {
        file.read_exact(&mut buf[..part.len()])?;
        if &buf[..part.len()] != part {
            return Err(io::Error::other("Не совпадает содержимое компонента"));
        }
    }
    Ok(file)
}
fn launch() -> io::Result<()> {
    let path =
        std::path::PathBuf::from(env::var_os("LOCALAPPDATA").ok_or(io::ErrorKind::NotFound)?)
            .join(r"OrbitGTA5RP\Runtime")
            .join(env!("RUNTIME_ID"));
    fs::create_dir_all(&path)?;
    let core = path.join("orbit_core.dll");
    let _loader = materialize(
        &path.join("WebView2Loader.dll"),
        include_bytes!(env!("LOADER_DLL")),
    )?;
    let _core = materialize(&core, include_bytes!(env!("CORE_DLL")))?;
    unsafe {
        // LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR | LOAD_LIBRARY_SEARCH_SYSTEM32
        let module = LoadLibraryExW(wide(&core).as_ptr(), std::ptr::null_mut(), 0x900);
        if module.is_null() {
            return Err(io::Error::last_os_error());
        }
        let ptr = GetProcAddress(module, b"orbit_start\0".as_ptr());
        if ptr.is_null() {
            return Err(io::Error::last_os_error());
        }
        let run: unsafe extern "system" fn() = std::mem::transmute(ptr);
        run();
    }
    Ok(())
}
fn main() {
    if let Err(error) = launch() {
        if env::args().any(|a| a == "--preview") {
            let _ = fs::write("rust-preview.json", format!("Startup failed: {error}"));
            std::process::exit(1);
        }
        unsafe {
            MessageBoxW(
                std::ptr::null_mut(),
                wide(error.to_string()).as_ptr(),
                wide("GTA5RP Launcher").as_ptr(),
                16,
            );
        }
        std::process::exit(1);
    }
}
