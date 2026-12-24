//! A single poller tracks game transitions even when WebView2 is suspended.
use crate::{emit, game, preview, send, startup, suspend, State, Window};
use serde_json::Value;
use std::{sync::atomic::Ordering, thread, time::Duration};
use tauri::Manager;
use webview2_com::Microsoft::Web::WebView2::Win32::{ICoreWebView2Controller, ICoreWebView2_3};

// A suspended WebView manages its own memory target. A visible idle
// window keeps its timers, IPC and animations running.
fn low_memory(hidden: bool, focused: bool, asleep: bool, idle: bool) -> Option<bool> {
    (!asleep).then_some(hidden || !focused || idle)
}

// Only the two transitions cross IPC. A synchronous command keeps them
// ordered, with no blocking work or timers on the window thread.
#[tauri::command]
pub(crate) fn idle_window(window: Window, idle: bool) {
    let state = window.state::<State>();
    if window.label() == "main"
        && state.accepted.load(Ordering::Acquire)
        && state.idle.swap(idle, Ordering::AcqRel) != idle
    {
        memory_preference(&window);
    }
}

// Only request a transition. Recheck on the UI thread in case focus changed
// before the queued COM call ran. Older WebView2 versions keep their defaults.
pub(crate) fn memory_preference(window: &Window) {
    let current = window.clone();
    let _ = window.with_webview(move |web| {
        apply_budget(&current.state::<State>(), &web.controller());
    });
}

// TrySuspend and Resume change the target themselves. Never cache the previous
// target across those calls. Apply the current policy on the UI thread after
// resume, including when a background event wakes an otherwise hidden window.
fn apply_budget(state: &State, controller: &ICoreWebView2Controller) {
    let Some(low) = low_memory(
        state.hidden.load(Ordering::Acquire),
        state.focused.load(Ordering::Acquire),
        state.suspended.load(Ordering::Acquire),
        state.idle.load(Ordering::Acquire),
    ) else {
        return;
    };
    set_budget(controller, low);
    if let Some(probe) = &state.budget_probe {
        probe.observe(controller);
    }
}

pub(crate) fn set_budget(controller: &ICoreWebView2Controller, low: bool) {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
    };
    use windows_core::Interface;
    unsafe {
        if let Ok(view) = controller
            .CoreWebView2()
            .and_then(|v| v.cast::<ICoreWebView2_19>())
        {
            let _ = view.SetMemoryUsageTargetLevel(if low {
                COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
            } else {
                COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
            });
        }
    }
}

// Keep the same document when toggling the tray. Hiding the parent HWND
// alone does not tell WebView2 to release the compositor surfaces.
pub(crate) const TRAY_GRACE: Duration = Duration::from_secs(32);

// Only slot alerts need active JS polling while the window is in the tray.
// A game transition wakes the document to deliver an event, not to draw it.
pub(crate) fn wants_visible(state: &State) -> bool {
    !state.hidden.load(Ordering::Acquire) || state.slots.load(Ordering::Acquire)
}

// A failed request must be retryable. A late success must not supersede
// a game event, a restore or a new watcher that cancelled the request.
pub(crate) fn keep_suspended(state: &State, paused: bool) -> bool {
    if !paused || wants_visible(state) {
        state.suspended.store(false, Ordering::Release);
        return false;
    }
    state.suspended.load(Ordering::Acquire)
}

// On the UI thread, use the latest tray and slot state even for a late
// TrySuspend callback. Resume can reset the memory target to normal.
pub(crate) fn apply_visibility(
    state: &State,
    controller: &ICoreWebView2Controller,
    resume: Option<&ICoreWebView2_3>,
) {
    unsafe {
        let _ = controller.SetIsVisible(wants_visible(state));
        if resume.is_some_and(|view| view.Resume().is_err()) {
            return;
        }
    }
    apply_budget(state, controller);
}

#[derive(Default)]
pub(crate) struct TrayTimer(std::sync::Mutex<Option<std::time::Instant>>);

impl TrayTimer {
    fn set(&self, hidden: bool) {
        if let Ok(mut since) = self.0.lock() {
            if hidden {
                since.get_or_insert_with(std::time::Instant::now);
            } else {
                *since = None;
            }
        }
    }

    // Wake once at the grace deadline. After it expires normal polling must
    // continue if slot watches, a transition or a failed probe prevent sleep.
    fn until_grace(&self, poll: Duration) -> Duration {
        let remaining = self
            .0
            .lock()
            .ok()
            .and_then(|since| since.and_then(|time| TRAY_GRACE.checked_sub(time.elapsed())));
        remaining
            .filter(|d| !d.is_zero())
            .map_or(poll, |d| poll.min(d))
    }

    pub(crate) fn ready(&self) -> bool {
        self.0
            .lock()
            .is_ok_and(|since| since.is_some_and(|t| t.elapsed() >= TRAY_GRACE))
    }
}

pub(crate) fn set_tray(window: &Window, hidden: bool) {
    let state = window.state::<State>();
    state.tray_timer.set(hidden);
    state.hidden.store(hidden, Ordering::Release);
    sync_visibility(window);
    send(window, serde_json::json!({"inTray":hidden}));
    state.game.wake();
}

pub(crate) fn set_slots(window: &Window, watching: bool) {
    let state = window.state::<State>();
    if state.slots.swap(watching, Ordering::AcqRel) != watching
        && state.hidden.load(Ordering::Acquire)
    {
        sync_visibility(window);
        state.game.wake();
    }
}

fn sync_visibility(window: &Window) {
    let state = window.state::<State>();
    if wants_visible(&state) && state.suspended.swap(false, Ordering::AcqRel) {
        suspend(window, false);
    } else {
        let current = window.clone();
        let _ = window.with_webview(move |web| {
            let state = current.state::<State>();
            if state.suspended.load(Ordering::Acquire) {
                return;
            }
            apply_visibility(&state, &web.controller(), None);
        });
    }
}

fn playing_game(status: &Value) -> bool {
    status["game"].as_str().is_some_and(|s| !s.is_empty())
}

fn suspendable(status: &Value) -> bool {
    status["pending"].is_null()
        && status["gameStarting"] == false
        && status["rageInstalling"] == false
        && (playing_game(status) || status["rageRunning"] == false)
}

fn poll_delay(pending: bool, hidden: bool, suspended: bool, background_game: bool) -> Duration {
    let seconds = if pending {
        1
    } else if hidden {
        if suspended {
            20
        } else {
            10
        }
    } else if background_game {
        8
    } else {
        // Keep the UI responsiveness probe below its five-second gap limit.
        4
    };
    Duration::from_secs(seconds)
}

// The poller outlives each page. Only suppress a repeated snapshot after it
// was emitted successfully to the current WebView subscription.
#[derive(Default)]
struct Delivery {
    subscription: u64,
    previous: Option<Value>,
    unavailable: bool,
}

impl Delivery {
    fn subscribe(&mut self, subscription: u64) {
        if self.subscription != subscription {
            *self = Self {
                subscription,
                ..Self::default()
            };
        }
    }

    fn changed(&self, status: &Value) -> bool {
        self.previous.as_ref() != Some(status)
    }

    fn publish(&mut self, status: Value, emit: impl FnOnce(Value) -> bool) {
        self.unavailable = false;
        if self.changed(&status) {
            let mut event = status.clone();
            if self.previous.is_none() {
                event["initialGame"] = Value::Bool(true);
            }
            if emit(event) {
                self.previous = Some(status);
            }
        }
    }

    fn unavailable(&mut self, emit: impl FnOnce(Value) -> bool) {
        if !self.unavailable {
            self.unavailable = emit(serde_json::json!({"gameStatusUnavailable":true}));
        }
    }
}

pub(crate) fn monitor(window: Window) {
    let mut delivery = Delivery::default();
    let mut probe = startup::Responsiveness::default();
    // The preview drives its own states, including launches, in isolation.
    let s = window.state::<State>();
    let session = &s.game;
    if preview() || !session.attach_monitor() {
        return;
    }
    loop {
        if delivery.subscription == session.subscription() {
            let hidden = s.hidden.load(Ordering::Acquire);
            let suspended = s.suspended.load(Ordering::Acquire);
            let delay = poll_delay(
                session.pending(),
                hidden,
                suspended,
                session.playing() && !s.focused.load(Ordering::Acquire),
            );
            thread::park_timeout(
                if hidden && !suspended && !s.slots.load(Ordering::Acquire) {
                    s.tray_timer.until_grace(delay)
                } else {
                    delay
                },
            );
        }
        delivery.subscribe(session.subscription());
        let active = s.rendered.load(Ordering::Acquire)
            && !s.hidden.load(Ordering::Acquire)
            && !s.installing.load(Ordering::Acquire)
            && (!session.playing() || s.focused.load(Ordering::Acquire));
        probe.check(&window, active);
        let snapshot = game::game_status(session);
        if delivery.subscription != session.subscription() {
            continue;
        }
        let publish = |event| emit(&window, event).is_ok();
        if let Ok(status) = snapshot {
            session.set_playing(playing_game(&status));
            // Deliver transitions (especially game exit and deferred updates)
            // before suspending a stable, hidden view on the next poll.
            let idle = !delivery.changed(&status)
                && !wants_visible(&s)
                && !s.installing.load(Ordering::Acquire)
                && suspendable(&status);
            if !idle && s.suspended.swap(false, Ordering::AcqRel) {
                suspend(&window, false);
            }
            delivery.publish(status, publish);
            if idle && s.tray_timer.ready() && !s.suspended.swap(true, Ordering::AcqRel) {
                suspend(&window, true);
            }
        } else {
            // A failed probe must not look like the user closed the game.
            delivery.unavailable(publish);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn reloading_a_page_receives_the_same_game_as_an_initial_snapshot() {
        let mut delivery = Delivery::default();
        for game in ["Legacy", "Enhanced", ""] {
            let status = json!({"game":game});
            for _ in 0..2 {
                delivery.subscribe(delivery.subscription + 1);
                let mut events = Vec::new();
                for _ in 0..2 {
                    delivery.publish(status.clone(), |event| {
                        events.push(event);
                        true
                    });
                }
                assert_eq!(events, vec![json!({"game":game, "initialGame":true})]);
            }
        }
    }

    #[test]
    fn a_failed_probe_or_emit_does_not_consume_the_first_status() {
        let mut delivery = Delivery::default();
        delivery.subscribe(1);
        delivery.unavailable(|event| event["gameStatusUnavailable"] == true);
        delivery.unavailable(|_| panic!("duplicate warning"));
        let status = json!({"game":"Legacy"});
        delivery.publish(status.clone(), |_| false);
        assert!(delivery.changed(&status));
        delivery.publish(status.clone(), |event| event["initialGame"] == true);
        assert!(!delivery.changed(&status));
        let exit = json!({"game":""});
        delivery.publish(exit.clone(), |_| false);
        assert!(delivery.changed(&exit));
        delivery.publish(exit.clone(), |event| event == exit);
        assert!(!delivery.changed(&exit));
    }

    #[test]
    fn polling_prioritizes_an_active_handoff_and_respects_the_watchdog() {
        for hidden in [false, true] {
            for asleep in [false, true] {
                assert_eq!(poll_delay(true, hidden, asleep, false).as_millis(), 1000);
            }
        }
        let visible = poll_delay(false, false, false, false);
        assert!(visible.as_millis() > 2500 && visible.as_secs() < 5);
        assert_eq!(poll_delay(false, false, false, true).as_secs(), 8);
        assert_eq!(poll_delay(false, true, false, false).as_secs(), 10);
        assert_eq!(poll_delay(false, true, true, true).as_secs(), 20);
    }

    #[test]
    fn a_background_wake_keeps_the_controller_hidden_except_for_slot_watchers() {
        let state = State::default();
        assert!(wants_visible(&state));
        state.hidden.store(true, Ordering::Release);
        assert!(!wants_visible(&state));
        state.slots.store(true, Ordering::Release);
        assert!(wants_visible(&state));
        state.slots.store(false, Ordering::Release);
        assert!(!wants_visible(&state));
        state.hidden.store(false, Ordering::Release);
        assert!(wants_visible(&state));
    }

    #[test]
    fn suspension_failure_and_late_success_leave_the_view_awake() {
        let state = State::default();
        state.hidden.store(true, Ordering::Release);
        state.suspended.store(true, Ordering::Release);
        assert!(!keep_suspended(&state, false));
        assert!(!state.suspended.load(Ordering::Acquire));
        assert!(!keep_suspended(&state, true));
        state.suspended.store(true, Ordering::Release);
        assert!(keep_suspended(&state, true));
        state.slots.store(true, Ordering::Release);
        assert!(!keep_suspended(&state, true));
        assert!(!state.suspended.load(Ordering::Acquire));
    }

    #[test]
    fn memory_budget_follows_visibility_even_before_game_launch() {
        assert_eq!(low_memory(false, true, false, true), Some(true));
        assert_eq!(low_memory(false, true, true, true), None);
        assert_eq!(low_memory(true, false, false, false), Some(true));
        assert_eq!(low_memory(true, true, false, false), Some(true));
        assert_eq!(low_memory(false, false, false, false), Some(true));
        assert_eq!(low_memory(false, true, false, false), Some(false));
        assert_eq!(low_memory(true, false, true, false), None);
        assert_eq!(low_memory(false, true, true, false), None);
    }
    #[test]
    fn restoring_or_reopening_cannot_inherit_an_expired_tray_deadline() {
        let timer = TrayTimer::default();
        assert!(!timer.ready());
        timer.set(true);
        assert!(!timer.ready());
        *timer.0.lock().unwrap() = Some(std::time::Instant::now() - TRAY_GRACE);
        assert!(timer.ready());
        timer.set(true);
        assert!(timer.ready());
        timer.set(false);
        assert!(!timer.ready());
        timer.set(true);
        assert!(!timer.ready());
    }

    #[test]
    fn tray_deadline_shortens_one_poll_without_spinning_or_delaying_launch() {
        let timer = TrayTimer::default();
        let poll = Duration::from_secs(10);
        assert_eq!(timer.until_grace(poll), poll);
        *timer.0.lock().unwrap() =
            Some(std::time::Instant::now() - TRAY_GRACE + Duration::from_secs(2));
        let shortened = timer.until_grace(poll);
        assert!(shortened > Duration::from_secs(1) && shortened <= Duration::from_secs(2));
        let launch = Duration::from_secs(1);
        assert_eq!(timer.until_grace(launch), launch);
        *timer.0.lock().unwrap() = Some(std::time::Instant::now() - TRAY_GRACE);
        assert_eq!(timer.until_grace(poll), poll);
    }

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
