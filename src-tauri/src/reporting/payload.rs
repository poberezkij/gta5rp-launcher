//! Map local exceptions to a closed set of fields. Check paths again when
//! reading a report from disk, even if it came from this build.
use super::{now, Kind, Position, Report};
use crate::VERSION;
use sentry::protocol::{Event, Exception, Frame, Stacktrace};
use std::time::{Duration, UNIX_EPOCH};
use uuid::Uuid;

const FILES: &[&str] = &[
    "src-tauri/src/background.rs",
    "src-tauri/src/cache.rs",
    "src-tauri/src/cache/covers.rs",
    "src-tauri/src/cache/servers.rs",
    "src-tauri/src/commands.rs",
    "src-tauri/src/game.rs",
    "src-tauri/src/game/hardware.rs",
    "src-tauri/src/game/launch.rs",
    "src-tauri/src/game/progress.rs",
    "src-tauri/src/game/windows.rs",
    "src-tauri/src/game/library.rs",
    "src-tauri/src/lib.rs",
    "src-tauri/src/migration.rs",
    "src-tauri/src/platform.rs",
    "src-tauri/src/portal.rs",
    "src-tauri/src/screenshots.rs",
    "src-tauri/src/updates.rs",
    "src-tauri/src/updates/activation.rs",
    "src-tauri/src/updates/recovery.rs",
    "src-tauri/src/updates/staging.rs",
    "src-tauri/src/updates/replace.rs",
    "src-tauri/src/updates/space.rs",
    "ui/app.js",
    "ui/brands.js",
    "ui/core/bridge.js",
    "ui/core/dom.js",
    "ui/core/format.js",
    "ui/core/navigation.js",
    "ui/core/select.js",
    "ui/core/state.js",
    "ui/core/storage.js",
    "ui/domain/changelog.js",
    "ui/domain/hardware.js",
    "ui/domain/launch.js",
    "ui/domain/launchSteps.js",
    "ui/domain/population.js",
    "ui/domain/preferences.js",
    "ui/domain/remedies.js",
    "src-tauri/src/startup.rs",
    "ui/domain/themes.js",
    "ui/domain/gameStatus.js",
    "ui/domain/transfer.js",
    "ui/events.js",
    "ui/events/game.js",
    "ui/events/news.js",
    "ui/events/updates.js",
    "ui/icons.js",
    "ui/main.js",
    "ui/preview.js",
    "ui/screens/appearance.js",
    "ui/screens/diagnostics.js",
    "ui/screens/news.js",
    "ui/screens/profile.js",
    "ui/screens/releases.js",
    "ui/screens/servers.js",
    "ui/screens/settings.js",
    "ui/screens/updates.js",
    "ui/shell/community.js",
    "ui/shell/desktop.js",
    "ui/shell/intro.js",
    "ui/shell/launch.js",
    "ui/shell/launchProgress.js",
    "ui/shell/layout.js",
    "ui/shell/notifications.js",
    "ui/shell/winter.js",
    "src-tauri/src/reporting.rs",
    "src-tauri/src/reporting/payload.rs",
    "src-tauri/src/reporting/queue.rs",
    "src-tauri/src/reporting/transport.rs",
];

pub(super) fn position(path: &str, line: u32, column: u32) -> Option<Position> {
    let path = path.replace('\\', "/");
    let file = FILES.iter().find(|f| {
        **f == path
            || path
                .strip_suffix(**f)
                .is_some_and(|prefix| prefix.ends_with('/'))
            || f.strip_prefix("src-tauri/") == Some(path.as_str())
    })?;
    Some(Position {
        file: file.to_string(),
        line,
        column,
    })
}
pub(super) fn report(kind: Kind, frames: Vec<Position>) -> Report {
    let mut version = [0; 3];
    for (slot, part) in version.iter_mut().zip(VERSION.split('.')) {
        *slot = part.parse().unwrap_or_default()
    }
    Report {
        id: Uuid::new_v4().simple().to_string(),
        at: now(),
        kind,
        version,
        frames,
        build: crate::platform::reg(
            winreg::enums::HKEY_LOCAL_MACHINE,
            r"SOFTWARE\Microsoft\Windows NT\CurrentVersion",
            "CurrentBuildNumber",
        )
        .and_then(|v| v.parse().ok()),
    }
}
pub(super) fn event(r: &Report) -> Option<Event<'static>> {
    let id = Uuid::parse_str(&r.id).ok()?;
    let mut frames = vec![];
    for p in r.frames.iter().take(8) {
        let safe = position(&p.file, p.line, p.column)?;
        frames.push(Frame {
            filename: Some(safe.file),
            lineno: Some(p.line.into()),
            colno: Some(p.column.into()),
            in_app: Some(true),
            ..Default::default()
        });
    }
    let js = matches!(r.kind, Kind::JavaScriptError | Kind::UnhandledRejection);
    let kind = match r.kind {
        Kind::Connection(_, cause) => format!("Connection.{cause:?}"),
        k => format!("{k:?}"),
    };
    let test = r.kind == Kind::SentryTest;
    let [a, b, c] = r.version;
    let mut event = Event {
        event_id: id,
        timestamp: UNIX_EPOCH.checked_add(Duration::from_secs(r.at))?,
        release: Some(format!("gta5rp-launcher@{a}.{b}.{c}").into()),
        platform: if js { "javascript" } else { "native" }.into(),
        environment: Some(if test { "verification" } else { "production" }.into()),
        level: sentry::Level::Error,
        ..Default::default()
    };
    event.tags.insert(
        "component".into(),
        if js { "webview" } else { "rust" }.into(),
    );
    let stage = match r.kind {
        Kind::Connection(edition, cause) => {
            event.tags.insert("edition".into(), format!("{edition:?}"));
            event.tags.insert("cause".into(), format!("{cause:?}"));
            "launch"
        }
        Kind::LaunchTimeout | Kind::GameLaunch => "launch",
        Kind::ReleaseCheck | Kind::UpdateInstall => "update",
        Kind::DevBlog | Kind::News | Kind::ServerList => "feeds",
        Kind::JavaScriptError | Kind::UnhandledRejection => "interface",
        Kind::UncleanExit => {
            event.level = sentry::Level::Warning;
            "previous_session"
        }
        _ => "runtime",
    };
    event.tags.insert("stage".into(), stage.into());
    if let Some(build) = r.build {
        event.tags.insert("windows_build".into(), build.to_string());
    }
    event.exception.values.push(Exception {
        ty: kind.clone(),
        value: Some(if test {
            "Sentry test error - GTA5RP Launcher".into()
        } else {
            kind
        }),
        stacktrace: (!frames.is_empty()).then_some(Stacktrace {
            frames,
            ..Default::default()
        }),
        ..Default::default()
    });
    Some(event)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::reporting::classify;
    use std::path::Path;
    #[test]
    fn diagnostic_paths_name_existing_sources_once() {
        let project = Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap();
        let mut seen = std::collections::HashSet::new();
        for &path in FILES {
            assert!(seen.insert(path), "duplicate diagnostic path: {path}");
            assert!(
                project.join(path).is_file(),
                "missing diagnostic source: {path}"
            );
        }
    }

    #[test]
    fn launch_tags_are_closed_enums() {
        let kind = classify("server33:Enhanced", r"Путь C:\Users\Private\ragemp_v.exe");
        let r = report(kind, vec![]);
        let e = event(&r).unwrap();
        assert_eq!(e.tags["stage"], "launch");
        assert_eq!(e.tags["edition"], "Enhanced");
        assert_eq!(e.tags["cause"], "Client");
        let payload = serde_json::to_string(&e).unwrap();
        assert!(!payload.contains("Private") && !payload.contains("server33"));
        assert_ne!(classify("server33:Legacy", "нет сервера"), kind);
    }
    #[test]
    fn strips_paths() {
        let frame = position(r"C:\Users\Private\repo\ui\screens\news.js", 24, 1).unwrap();
        let r = report(Kind::JavaScriptError, vec![frame]);
        let payload = serde_json::to_string(&event(&r).unwrap()).unwrap();
        assert!(payload.contains("ui/screens/news.js"));
        assert!(!payload.contains("Private"));
        assert!(position("file:///C:/Users/Private/passwords", 4, 1).is_none());
    }
    #[test]
    fn rejects_untrusted_frames() {
        let r = report(
            Kind::RustPanic,
            vec![Position {
                file: "secret.txt".into(),
                line: 2,
                column: 3,
            }],
        );
        assert!(event(&r).is_none());
    }
}
