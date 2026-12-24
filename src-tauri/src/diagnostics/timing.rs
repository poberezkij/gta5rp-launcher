//! Monotonic offsets from main(). Restoring the tray or reloading a page must
//! not change the first successful startup.
use serde::Serialize;

pub(crate) enum Stage {
    CoreReady,
    WindowStart,
    WindowReady,
    FrontendReady,
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Startup {
    core_ready_ms: Option<u64>,
    window_start_ms: Option<u64>,
    window_ready_ms: Option<u64>,
    frontend_ready_ms: Option<u64>,
}

impl Startup {
    pub(super) fn mark(&mut self, stage: Stage, ms: u64) {
        if self.frontend_ready_ms.is_some() {
            return;
        }
        match stage {
            Stage::CoreReady => self.core_ready_ms = Some(ms),
            // A failed deferred window creation may be retried.
            Stage::WindowStart if self.window_ready_ms.is_none() => self.window_start_ms = Some(ms),
            Stage::WindowStart => {}
            Stage::WindowReady => self.window_ready_ms = Some(ms),
            Stage::FrontendReady => self.frontend_ready_ms = Some(ms),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn keeps_first_ready_and_separates_deferred_window_retry() {
        let mut start = Startup::default();
        start.mark(Stage::CoreReady, 80);
        start.mark(Stage::WindowStart, 5000);
        start.mark(Stage::WindowStart, 8000);
        start.mark(Stage::WindowReady, 8500);
        start.mark(Stage::FrontendReady, 8600);
        start.mark(Stage::FrontendReady, 10000);
        assert_eq!(start.core_ready_ms, Some(80));
        assert_eq!(start.window_start_ms, Some(8000));
        assert_eq!(start.window_ready_ms, Some(8500));
        assert_eq!(start.frontend_ready_ms, Some(8600));
    }
}
