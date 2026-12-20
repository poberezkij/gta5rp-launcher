//! Evidence collected only during an explicit launch. No process names, paths or
//! identifiers leave the native side as part of the launch timeline.
use super::windows::{image, Background};
use serde::Serialize;
use std::path::PathBuf;

#[derive(Default, Clone, Copy)]
pub(super) struct Signals {
    pub rage_parent: u32,
    pub steam: bool,
    pub epic: bool,
    pub rockstar: u32,
    rockstar_ui: u32,
    pub eac: u32,
    pub bootstrap: u32,
}
impl Signals {
    pub fn resolve_store_window(&mut self, helpers: &[(u32, u32)]) {
        if self.rockstar == 0 {
            return;
        }
        for &(pid, parent) in helpers {
            if parent == self.rockstar
                && image(pid).is_some_and(|p| {
                    p.to_string_lossy()
                        .to_ascii_lowercase()
                        .ends_with(r"\rockstar games\social club\socialclubhelper.exe")
                })
            {
                self.rockstar_ui = pid;
                break;
            }
        }
    }

    fn new_store_windows(&self, initial: &Self) -> [u32; 2] {
        if initial.rockstar == 0 && self.rockstar != 0 {
            [self.rockstar, self.rockstar_ui]
        } else {
            [0; 2]
        }
    }

    pub fn record(&mut self, pid: u32, is: impl Fn(&[u8]) -> bool) {
        if is(b"steam.exe") {
            self.steam = true;
        } else if is(b"EpicGamesLauncher.exe") {
            self.epic = true;
        } else if is(b"Launcher.exe")
            && image(pid).is_some_and(|p| {
                p.to_string_lossy()
                    .to_ascii_lowercase()
                    .ends_with(r"\rockstar games\launcher\launcher.exe")
            })
        {
            self.rockstar = pid;
        } else if is(b"EasyAntiCheat_EOS.exe") || is(b"EasyAntiCheat.exe") {
            self.eac = pid;
        } else if is(b"EACLauncher.exe") {
            self.bootstrap = pid;
        }
    }
}

#[derive(Default, Serialize)]
pub(super) struct Progress {
    pub platform: String,
    pub edition: &'static str,
    pub already: Vec<&'static str>,
    pub seen: Vec<&'static str>,
    pub released: bool,
    #[serde(skip)]
    initial: Signals,
    #[serde(skip)]
    dir: PathBuf,
    #[serde(skip)]
    windows: Background,
    #[serde(skip)]
    fresh: bool,
    #[serde(skip)]
    pub updater: u32,
}

impl Progress {
    pub fn new(
        platform: String,
        edition: &'static str,
        initial: Signals,
        dir: PathBuf,
        fresh: bool,
        launcher: usize,
    ) -> Self {
        let mut p = Self {
            platform,
            edition,
            initial,
            dir,
            fresh,
            windows: Background::from_launcher(launcher),
            ..Default::default()
        };
        if initial.steam && p.platform == "steam" {
            p.already.push("steam");
        }
        if initial.epic && p.platform == "egs" {
            p.already.push("egs");
        }
        if initial.rockstar != 0 {
            p.already.push("rockstar");
        }
        p
    }
    fn observe(&mut self, key: &'static str, active: bool) {
        if active && !self.already.contains(&key) && !self.seen.contains(&key) {
            self.seen.push(key);
        }
    }
    pub fn update(&mut self, signals: Signals, rage: u32, updater: u32, starting: bool) {
        self.observe("rage", rage != 0);
        self.observe("steam", self.platform == "steam" && signals.steam);
        self.observe("egs", self.platform == "egs" && signals.epic);
        self.observe("rockstar", signals.rockstar != 0);
        self.observe(
            "eac",
            (signals.bootstrap != 0 && signals.bootstrap != self.initial.bootstrap)
                || (signals.eac != 0 && signals.eac != self.initial.eac),
        );
        self.observe("process", starting);
        if self.released || self.fresh {
            return;
        }
        let client = if rage != 0
            && ((self.updater != 0 && signals.rage_parent == self.updater)
                || image(rage).is_some_and(|p| p.parent() == Some(&self.dir)))
        {
            rage
        } else {
            0
        };
        let store = signals.new_store_windows(&self.initial);
        // Once the anti-cheat or game appears, stop managing window order.
        if starting || self.seen.contains(&"eac") {
            self.windows.stop_covering();
            return;
        }
        self.windows.update(updater, client, store);
    }
    // A slow store launch must not pop a minimized RAGE window back up.
    // Keep the explicit reveal action available after the first minute.
    pub fn stop_folding(&mut self) {
        self.windows.stop_folding();
    }
    pub fn reveal(&mut self) {
        self.released = true;
        self.windows.reveal();
    }
    pub fn release(&mut self) {
        self.released = true;
        self.windows.release();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_a_new_rockstar_launch_can_supply_a_store_window() {
        let empty = Signals::default();
        let parent = Signals {
            rockstar: 21,
            ..empty
        };
        let active = Signals {
            rockstar_ui: 42,
            ..parent
        };
        assert_eq!(parent.new_store_windows(&empty), [21, 0]);
        assert_eq!(active.new_store_windows(&empty), [21, 42]);
        assert_eq!(active.new_store_windows(&parent), [0; 2]);
        assert_eq!(
            Signals {
                rockstar_ui: 42,
                ..empty
            }
            .new_store_windows(&empty),
            [0; 2]
        );
        let mut unrelated = parent;
        unrelated.resolve_store_window(&[(std::process::id(), 22)]);
        assert_eq!(unrelated.rockstar_ui, 0);
    }
    #[test]
    fn slow_launch_still_allows_manual_reveal() {
        let mut p = Progress::default();
        p.stop_folding();
        assert!(!p.released);
        p.reveal();
        assert!(p.released);
    }
    #[test]
    fn unrelated_services_and_other_stores_do_not_complete_launch_steps() {
        let old = Signals {
            steam: true,
            rockstar: 1,
            eac: 2,
            epic: true,
            ..Signals::default()
        };
        let mut p = Progress::new("steam".into(), "Legacy", old, PathBuf::new(), true, 0);
        p.update(old, 0, 0, false);
        assert_eq!(p.already, ["steam", "rockstar"]);
        assert!(p.seen.is_empty());
        p.update(
            Signals {
                bootstrap: 31,
                ..old
            },
            7,
            0,
            false,
        );
        p.update(old, 7, 0, true);
        p.update(Signals::default(), 0, 0, false);
        assert_eq!(p.seen, ["rage", "eac", "process"]);
        p.release();
        assert!(p.released);
    }
    #[test]
    fn a_bootstrap_that_predates_play_does_not_confirm_anti_cheat() {
        let old = Signals {
            bootstrap: 11,
            ..Signals::default()
        };
        let mut p = Progress::new("steam".into(), "Legacy", old, PathBuf::new(), true, 0);
        p.update(old, 0, 0, false);
        assert!(p.seen.is_empty());
        let mut next = old;
        next.bootstrap = 12;
        p.update(next, 0, 0, false);
        assert_eq!(p.seen, ["eac"]);
    }
    #[test]
    fn a_new_service_is_observed_even_when_its_bootstrap_is_missed() {
        let mut p = Progress::new(
            "egs".into(),
            "Enhanced",
            Signals::default(),
            PathBuf::new(),
            true,
            0,
        );
        p.update(
            Signals {
                eac: 22,
                steam: true,
                epic: true,
                ..Signals::default()
            },
            0,
            0,
            false,
        );
        assert_eq!(p.seen, ["egs", "eac"]);
    }
}
