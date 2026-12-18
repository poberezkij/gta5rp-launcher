//! A missing clean exit is a hint, not proof of a crash. Only incomplete boots count.
use crate::{folder, preview, reporting, updates};
use std::fs;

fn path() -> std::path::PathBuf {
    folder().join("startup-v1")
}
fn save(count: u8) {
    if !preview() {
        let _ = fs::create_dir_all(folder());
        let _ = fs::write(path(), format!("{} {count}", std::process::id()));
    }
}
fn previous(text: &str, restarting: bool) -> Option<u8> {
    if restarting {
        return None;
    }
    let (pid, count) = text.split_once(' ')?;
    pid.parse::<u32>().ok()?;
    count.parse().ok()
}
pub fn begin() -> bool {
    if preview() {
        return false;
    }
    let prior = previous(
        &fs::read_to_string(path()).unwrap_or_default(),
        updates::restarting(),
    );
    let count = prior.unwrap_or_default();
    save(count.saturating_add(1));
    if prior.is_some() {
        reporting::capture(reporting::Kind::UncleanExit);
    }
    count >= 2 || std::env::args().any(|a| a == "--safe-mode")
}
pub fn ready() {
    save(0);
}
pub fn finish() {
    if preview() {
        return;
    }
    // During an upgrade the child owns the record before the parent exits.
    if fs::read_to_string(path()).is_ok_and(|v| v.starts_with(&format!("{} ", std::process::id())))
    {
        let _ = fs::remove_file(path());
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_incomplete_boots_count() {
        assert_eq!(previous("987 2", false), Some(2));
        assert_eq!(previous("987 0", false), Some(0));
        assert_eq!(previous("987 2", true), None);
        assert_eq!(previous("broken", false), None);
    }
}
