//! One short sample on explicit refresh. Process identities stay inside the
//! measurement and never enter the serializable report or the event log.
use crate::{game, platform::Handle};
use serde::Serialize;
use std::{
    collections::HashMap,
    time::{Duration, Instant},
};
use windows_sys::Win32::{
    Foundation::FILETIME,
    System::{
        ProcessStatus::{K32GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS_EX},
        Threading::{
            GetActiveProcessorCount, GetProcessTimes, OpenProcess, ALL_PROCESSOR_GROUPS,
            PROCESS_QUERY_LIMITED_INFORMATION,
        },
    },
};

#[derive(Serialize)]
#[serde(
    tag = "status",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub(super) enum Sample {
    NotRequested,
    Unavailable,
    Measured {
        processes: usize,
        #[serde(rename = "privateMiB")]
        private_mib: u64,
        cpu_percent: f64,
        interval_ms: u64,
    },
}

struct Counters {
    created: u64,
    cpu_ticks: u64,
    private_bytes: u64,
}

fn ticks(time: FILETIME) -> u64 {
    (u64::from(time.dwHighDateTime) << 32) | u64::from(time.dwLowDateTime)
}

fn read(pid: u32) -> Option<Counters> {
    let mut created = FILETIME::default();
    let mut exited = FILETIME::default();
    let mut kernel = FILETIME::default();
    let mut user = FILETIME::default();
    let mut memory = PROCESS_MEMORY_COUNTERS_EX {
        cb: std::mem::size_of::<PROCESS_MEMORY_COUNTERS_EX>() as u32,
        ..Default::default()
    };
    // SAFETY: Handle closes the non-inheritable process handle on all paths.
    // The EX buffer starts with PROCESS_MEMORY_COUNTERS and carries its full size.
    unsafe {
        let handle = Handle(OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid));
        if handle.0.is_null()
            || GetProcessTimes(handle.0, &mut created, &mut exited, &mut kernel, &mut user) == 0
            || K32GetProcessMemoryInfo(handle.0, (&raw mut memory).cast(), memory.cb) == 0
        {
            return None;
        }
    }
    Some(Counters {
        created: ticks(created),
        cpu_ticks: ticks(kernel).checked_add(ticks(user))?,
        private_bytes: memory.PrivateUsage as u64,
    })
}

type Tree = HashMap<u32, Counters>;

fn collect(
    root: u32,
    children: &HashMap<u32, Vec<u32>>,
    read: impl Fn(u32) -> Option<Counters>,
) -> Option<Tree> {
    let mut tree = Tree::new();
    let mut queue = vec![(root, 0)];
    while let Some((pid, parent_created)) = queue.pop() {
        let counters = read(pid)?;
        // A parent PID can be reused after the original process exited.
        if counters.created < parent_created || tree.contains_key(&pid) {
            return None;
        }
        if let Some(webviews) = children.get(&pid) {
            queue.extend(webviews.iter().map(|child| (*child, counters.created)));
        }
        tree.insert(pid, counters);
    }
    // Diagnostics is displayed in WebView2. Reporting only the launcher
    // would significantly underestimate usage.
    (tree.len() > 1).then_some(tree)
}

fn snapshot() -> Option<Tree> {
    let mut children = HashMap::<_, Vec<_>>::new();
    game::visit_process_tree(|pid, parent, name| {
        if game::named(name, b"msedgewebview2.exe") {
            children.entry(parent).or_default().push(pid);
        }
    })
    .ok()?;
    collect(std::process::id(), &children, read)
}

fn compare(before: &Tree, after: &Tree, elapsed: Duration, processors: u32) -> Option<Sample> {
    if processors == 0 || elapsed.as_millis() == 0 || before.len() != after.len() {
        return None;
    }
    let mut cpu = 0u64;
    let mut bytes = 0u64;
    for (pid, current) in after {
        let old = before.get(pid)?;
        if old.created != current.created {
            return None;
        }
        cpu = cpu.checked_add(current.cpu_ticks.checked_sub(old.cpu_ticks)?)?;
        bytes = bytes.checked_add(current.private_bytes)?;
    }
    // GetProcessTimes counts 100 ns ticks. Use actual monotonic elapsed time,
    // normalized across all logical processors, and round to tenths of a percent.
    let capacity = elapsed.as_secs_f64() * 10_000_000.0 * f64::from(processors);
    Some(Sample::Measured {
        processes: after.len(),
        private_mib: bytes.div_ceil(1 << 20),
        cpu_percent: (cpu as f64 * 1000.0 / capacity).round().min(1000.0) / 10.0,
        interval_ms: elapsed.as_millis() as u64,
    })
}

fn measure() -> Option<Sample> {
    let before = snapshot()?;
    let start = Instant::now();
    std::thread::sleep(Duration::from_millis(500));
    let after = snapshot()?;
    // SAFETY: the documented all-groups selector takes no pointers.
    let processors = unsafe { GetActiveProcessorCount(ALL_PROCESSOR_GROUPS) };
    compare(&before, &after, start.elapsed(), processors)
}

pub(super) fn sample(requested: bool) -> Sample {
    if !requested {
        return Sample::NotRequested;
    }
    measure().unwrap_or(Sample::Unavailable)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn fixture(pid: u32) -> Option<Counters> {
        Some(Counters {
            created: u64::from(pid),
            cpu_ticks: 100,
            private_bytes: 1 << 20,
        })
    }

    #[test]
    fn excludes_other_webviews_and_normalizes_cpu_over_actual_interval() {
        let children = HashMap::from([(1, vec![2]), (2, vec![3]), (8, vec![9])]);
        let before = collect(1, &children, fixture).unwrap();
        let mut after = collect(1, &children, fixture).unwrap();
        after.get_mut(&1).unwrap().cpu_ticks += 500_000;
        after.get_mut(&3).unwrap().cpu_ticks += 1_500_000;
        let result = compare(&before, &after, Duration::from_millis(800), 2).unwrap();
        assert_eq!(
            json!(result),
            json!({"status":"measured","processes":3,"privateMiB":3,"cpuPercent":12.5,"intervalMs":800})
        );
    }

    #[test]
    fn missing_process_access_denied_or_reused_pid_never_yields_partial_totals() {
        assert_eq!(json!(sample(false)), json!({"status":"notRequested"}));
        assert!(collect(1, &HashMap::new(), fixture).is_none());
        let children = HashMap::from([(1, vec![2])]);
        assert!(collect(1, &children, |pid| if pid == 2 {
            None
        } else {
            fixture(pid)
        })
        .is_none());
        assert!(collect(2, &HashMap::from([(2, vec![1])]), fixture).is_none());
        let before = collect(1, &children, fixture).unwrap();
        let mut after = collect(1, &children, fixture).unwrap();
        let second = Duration::from_secs(1);
        assert!(compare(&before, &after, second, 0).is_none());
        after.get_mut(&2).unwrap().created += 1;
        assert!(compare(&before, &after, second, 2).is_none());
        after.remove(&2);
        assert!(compare(&before, &after, second, 2).is_none());
    }

    #[test]
    fn native_counters_can_read_this_test_process() {
        assert!(read(std::process::id()).is_some_and(|c| c.private_bytes > 0));
    }
}
