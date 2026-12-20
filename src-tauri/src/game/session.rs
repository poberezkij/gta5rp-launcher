//! One game session per application, independent of WebView reloads.
use super::{
    launch::Pending,
    library::{rage, scan, Game, Rage},
};
use std::{
    os::windows::io::OwnedHandle,
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Arc, Mutex, MutexGuard, OnceLock, TryLockResult, Weak,
    },
    thread::{self, Thread},
};

#[derive(Default)]
pub(crate) struct Session {
    pub(super) pending: Mutex<Option<Pending>>,
    pub(super) installer: Mutex<Option<OwnedHandle>>,
    launch_gate: Mutex<()>,
    playing: AtomicBool,
    poller: OnceLock<Thread>,
    subscription: AtomicU64,
    discovery: Mutex<Weak<OnceLock<Inventory>>>,
}

impl Session {
    pub(crate) fn launch_guard(&self) -> TryLockResult<MutexGuard<'_, ()>> {
        self.launch_gate.try_lock()
    }

    pub(crate) fn pending(&self) -> bool {
        self.pending.try_lock().map_or(true, |v| v.is_some())
    }

    pub(crate) fn playing(&self) -> bool {
        self.playing.load(Ordering::Acquire)
    }

    pub(crate) fn set_playing(&self, playing: bool) {
        self.playing.store(playing, Ordering::Release);
    }

    pub(crate) fn attach_monitor(&self) -> bool {
        self.poller.set(thread::current()).is_ok()
    }

    pub(crate) fn wake(&self) {
        if let Some(thread) = self.poller.get() {
            thread.unpark();
        }
    }

    pub(crate) fn subscribe(&self) {
        self.subscription.fetch_add(1, Ordering::AcqRel);
        self.wake();
    }

    pub(crate) fn subscription(&self) -> u64 {
        self.subscription.load(Ordering::Acquire)
    }

    // Startup can elicit a concurrent scan when RAGE MP is already running.
    // Share only overlapping reads. Launch and diagnostics always scan afresh.
    pub(crate) fn scan(&self) -> Scan {
        let mut current = self.discovery.lock().unwrap();
        if let Some(running) = current.upgrade() {
            return Scan(running);
        }
        let next = Arc::new(OnceLock::new());
        *current = Arc::downgrade(&next);
        Scan(next)
    }
}

pub(crate) struct Scan(Arc<OnceLock<Inventory>>);

pub(crate) struct Inventory {
    pub(crate) games: Vec<Game>,
    pub(super) client: Rage,
}

impl Scan {
    pub(crate) fn read(&self) -> &Inventory {
        self.0.get_or_init(|| Inventory {
            games: scan(),
            client: rage(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn overlapping_reads_share_one_result_without_caching_later_scans() {
        let session = Session::default();
        let first = session.scan();
        let second = session.scan();
        first.0.get_or_init(|| Inventory {
            games: vec![],
            client: Rage::Missing,
        });
        assert!(Arc::ptr_eq(&first.0, &second.0));
        drop(first);
        assert!(matches!(second.read().client, Rage::Missing));
        drop(second);
        assert!(session.scan().0.get().is_none());
    }

    #[test]
    fn a_new_subscription_keeps_the_existing_game_and_launch_guard() {
        let session = Session::default();
        session.subscribe();
        let before = session.subscription();
        session.set_playing(true);
        let _launch = session.launch_guard().unwrap();
        session.subscribe();
        assert_ne!(before, session.subscription());
        assert!(session.playing());
        assert!(session.launch_guard().is_err());
    }
}
