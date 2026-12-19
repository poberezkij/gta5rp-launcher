//! Windows hardware snapshot for the settings page.
use super::library::{rage, scan};
use crate::{
    folder,
    platform::{reg, wide, Handle},
};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    path::Path,
    thread,
    time::{Duration, Instant},
};
use windows_sys::Win32::{
    Foundation::*,
    Storage::FileSystem::*,
    System::{SystemInformation::*, Threading::GetSystemTimes},
};
use winreg::enums::HKEY_LOCAL_MACHINE;
fn cpu_ticks() -> Option<(u64, u64)> {
    let (mut idle, mut kernel, mut user) = (
        FILETIME::default(),
        FILETIME::default(),
        FILETIME::default(),
    );
    if unsafe { GetSystemTimes(&mut idle, &mut kernel, &mut user) } == 0 {
        return None;
    }
    let ticks = |t: FILETIME| ((t.dwHighDateTime as u64) << 32) | t.dwLowDateTime as u64;
    Some((ticks(idle), ticks(kernel) + ticks(user)))
}
fn adapters() -> Vec<Value> {
    use windows::Win32::Graphics::Dxgi::*;
    let mut result = Vec::new();
    unsafe {
        let Ok(factory) = CreateDXGIFactory1::<IDXGIFactory1>() else {
            return result;
        };
        for index in 0..32 {
            let Ok(card) = factory.EnumAdapters1(index) else {
                break;
            };
            let Ok(desc) = card.GetDesc1() else { continue };
            if desc.Flags & DXGI_ADAPTER_FLAG_SOFTWARE.0 as u32 != 0 {
                continue;
            }
            let end = desc
                .Description
                .iter()
                .position(|&x| x == 0)
                .unwrap_or(desc.Description.len());
            let name = String::from_utf16_lossy(&desc.Description[..end]);
            result.push(json!({"name":name,"vram":desc.DedicatedVideoMemory as f64/1073741824.0}));
        }
    }
    result
}
// Read-only storage hint. A non-rotating drive does not prove DirectStorage support.
fn solid_state(root: &str) -> Option<bool> {
    use windows_sys::Win32::System::{Ioctl::*, IO::DeviceIoControl};
    let letter = root.strip_suffix('\\')?;
    if letter.len() != 2 || !letter.ends_with(':') {
        return None;
    }
    unsafe {
        let raw = CreateFileW(
            wide(format!(r"\\.\{letter}")).as_ptr(),
            0,
            FILE_SHARE_READ | FILE_SHARE_WRITE,
            std::ptr::null(),
            OPEN_EXISTING,
            0,
            std::ptr::null_mut(),
        );
        if raw == INVALID_HANDLE_VALUE {
            return None;
        }
        let handle = Handle(raw);
        let query = STORAGE_PROPERTY_QUERY {
            PropertyId: StorageDeviceSeekPenaltyProperty,
            QueryType: PropertyStandardQuery,
            ..Default::default()
        };
        let mut info = DEVICE_SEEK_PENALTY_DESCRIPTOR::default();
        let mut bytes = 0;
        let size = std::mem::size_of_val(&info) as u32;
        let success = DeviceIoControl(
            handle.0,
            IOCTL_STORAGE_QUERY_PROPERTY,
            std::ptr::from_ref(&query).cast(),
            std::mem::size_of_val(&query) as u32,
            std::ptr::from_mut(&mut info).cast(),
            size,
            &mut bytes,
            std::ptr::null_mut(),
        );
        (success != 0 && bytes >= size).then_some(!info.IncursSeekPenalty)
    }
}
fn volume(path: &Path) -> Value {
    let mut buffer = [0u16; 512];
    let drive = if unsafe {
        GetVolumePathNameW(
            wide(path).as_ptr(),
            buffer.as_mut_ptr(),
            buffer.len() as u32,
        )
    } != 0
    {
        String::from_utf16_lossy(
            &buffer[..buffer.iter().position(|&c| c == 0).unwrap_or(buffer.len())],
        )
    } else {
        return Value::Null;
    };
    let (mut free, mut total) = (0, 0);
    if unsafe {
        GetDiskFreeSpaceExW(
            wide(&drive).as_ptr(),
            &mut free,
            &mut total,
            std::ptr::null_mut(),
        )
    } == 0
    {
        return Value::Null;
    }
    json!({"drive":drive,"free":free as f64/1073741824.0,"total":total as f64/1073741824.0,"ssd":solid_state(&drive)})
}
pub fn system() -> Value {
    let before = cpu_ticks();
    let start = Instant::now();
    let games = scan();
    let mut volumes = HashMap::new();
    for g in &games {
        volumes.insert(g.edition, volume(&g.dir));
    }
    if games.is_empty() {
        volumes.insert("default", volume(&folder()));
    }
    let mut ram = 0;
    let mut memory = MEMORYSTATUSEX {
        dwLength: std::mem::size_of::<MEMORYSTATUSEX>() as u32,
        ..Default::default()
    };
    unsafe {
        GetPhysicallyInstalledSystemMemory(&mut ram);
        GlobalMemoryStatusEx(&mut memory);
    }
    let cpu = reg(
        HKEY_LOCAL_MACHINE,
        r"HARDWARE\DESCRIPTION\System\CentralProcessor\0",
        "ProcessorNameString",
    );
    let build = reg(
        HKEY_LOCAL_MACHINE,
        r"SOFTWARE\Microsoft\Windows NT\CurrentVersion",
        "CurrentBuildNumber",
    )
    .and_then(|b| b.parse::<u32>().ok());
    let cards = adapters();
    thread::sleep(Duration::from_millis(350).saturating_sub(start.elapsed()));
    let usage = before.zip(cpu_ticks()).and_then(|((i, t), (idle, total))| {
        let delta = total.checked_sub(t)?;
        let busy = delta.checked_sub(idle.checked_sub(i)?)?;
        (busy * 100).checked_div(delta)
    });
    let client = rage();
    json!({"system":{"games":games,"cpu":cpu,"usage":usage,"build":build,"ram":(ram+524288)>>20,
        "usable":memory.ullTotalPhys as f64/1073741824.0,"available":memory.ullAvailPhys as f64/1073741824.0,
        "gpu":cards,"volumes":volumes,"ragePath":client.path(),"rageRepair":client.needs_repair()}})
}
