//! A single poller tracks game transitions even when WebView2 is suspended.
use crate::{game, preview, reporting, send, startup, suspend, State, Window};
use serde_json::{json, Value};
use std::{sync::atomic::Ordering, thread, time::Duration};
use tauri::Manager;

fn playing_game(status: &Value) -> bool {
    status["game"].as_str().is_some_and(|s| !s.is_empty())
}

fn suspendable(status: &Value) -> bool {
    status["pending"].is_null()
        && status["gameStarting"] == false
        && status["rageInstalling"] == false
        && (playing_game(status) || status["rageRunning"] == false)
}

pub(crate) fn monitor(window: Window) {
    let mut previous: Option<Value> = None;
    let mut probe = startup::Responsiveness::default();
    // The preview drives its own states, including launches, in isolation.
    if preview() {
        return;
    }
    let _ = window.state::<State>().poller.set(thread::current());
    loop {
        let s = window.state::<State>();
        let pending = s.pending.try_lock().map_or(true, |v| v.is_some());
        let playing = previous.as_ref().is_some_and(playing_game);
        let foreground = s.focused.load(Ordering::Acquire);
        let hidden = s.hidden.load(Ordering::Acquire);
        let early = previous
            .as_ref()
            .and_then(|v| v["elapsed"].as_u64())
            .unwrap_or_default()
            < 60;
        let delay = if pending {
            if early {
                350
            } else {
                1000
            }
        } else if hidden {
            if s.suspended.load(Ordering::Acquire) {
                20000
            } else {
                10000
            }
        } else if playing && !foreground {
            5000
        } else {
            2500
        };
        thread::park_timeout(Duration::from_millis(delay));
        let active = s.rendered.load(Ordering::Acquire)
            && !s.hidden.load(Ordering::Acquire)
            && !s.installing.load(Ordering::Acquire)
            && (!playing || s.focused.load(Ordering::Acquire));
        probe.check(&window, active);
        if let Ok(mut status) = game::game_status(&s) {
            // Deliver transitions (especially game exit and deferred updates)
            // before suspending a stable, hidden view on the next poll.
            let changed = previous.as_ref() != Some(&status);
            let idle = !changed
                && s.hidden.load(Ordering::Acquire)
                && !s.slots.load(Ordering::Acquire)
                && !s.installing.load(Ordering::Acquire)
                && suspendable(&status);
            if status["timedOut"] == true {
                status["eventId"] = json!(reporting::capture_id(reporting::Kind::LaunchTimeout));
            }
            if !idle && s.suspended.swap(false, Ordering::AcqRel) {
                suspend(&window, false);
            }
            if changed {
                send(&window, status.clone());
                previous = Some(status);
            }
            if idle && !s.suspended.swap(true, Ordering::AcqRel) {
                suspend(&window, true);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_a_settled_session_can_sleep() {
        let mut status =
            json!({"game":"","gameStarting":false,"rageInstalling":false,"rageRunning":false});
        assert!(suspendable(&status));
        status["rageRunning"] = json!(true);
        assert!(!suspendable(&status));
        status["game"] = json!("Legacy");
        assert!(suspendable(&status));
        for key in ["gameStarting", "rageInstalling", "pending"] {
            let mut active = status.clone();
            active[key] = json!(true);
            assert!(!suspendable(&active));
        }
    }
}
