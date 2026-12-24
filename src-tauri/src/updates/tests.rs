use super::*;
use super::{recovery::previous, staging::reusable};
use uuid::Uuid;

#[test]
fn review_release_tick_reaches_an_unfocused_game_without_waking_the_tray() {
    let state = State::default();
    state.watch.store(true, Ordering::Release);
    state.game.set_playing(true);
    state.focused.store(false, Ordering::Release);
    assert!(release_tick(&state));
    state.hidden.store(true, Ordering::Release);
    assert!(!release_tick(&state));
    state.hidden.store(false, Ordering::Release);
    state.installing.store(true, Ordering::Release);
    assert!(!release_tick(&state));
    state.installing.store(false, Ordering::Release);
    state.watch.store(false, Ordering::Release);
    assert!(!release_tick(&state));
}

#[test]
fn archive_skips_broken_metadata_and_keeps_public_notes() {
    let mut row = json!({"tag_name":"v0.8.93", "published_at":"2026-12-19", "body":"note <!-- metadata -->", "prerelease":false, "draft":false});
    assert_eq!(release_entry(&row).unwrap()["body"], "note");
    row["body"] = Value::Null;
    assert_eq!(release_entry(&row).unwrap()["body"], "");
    for (field, invalid) in [
        ("tag_name", json!("bad")),
        ("published_at", Value::Null),
        ("published_at", json!("  ")),
        ("draft", json!(true)),
        ("prerelease", json!(true)),
    ] {
        let mut bad = row.clone();
        bad[field] = invalid;
        assert!(release_entry(&bad).is_none());
    }
}

#[test]
fn deferred_install_waits_for_a_second_game_and_reuses_only_verified_bytes() -> Result<()> {
    let state = State::default();
    let path = std::env::temp_dir().join(Uuid::new_v4().to_string());
    fs::write(&path, b"verified")?;
    let pkg = Package {
        v: [0, 8, 69],
        size: 8,
        url: String::new(),
        hash: digest(&mut fs::File::open(&path)?)?,
    };
    let staged = || HeldPackage {
        path: path.clone(),
        hash: pkg.hash.clone(),
    };
    let take = || state.held_update.lock().unwrap().take().unwrap();
    assert!(!commit_when_ready(
        &state,
        Install::Update { allowed_game: 0 },
        |allowed| {
            assert_eq!(allowed, 0);
            Ok(true)
        },
        staged(),
        |_| panic!("game busy")
    )?);
    let held = take();
    assert!(reusable(&held, &pkg));
    let gate = state.game.launch_guard().unwrap();
    assert!(!commit_when_ready(
        &state,
        Install::Update { allowed_game: 123 },
        |_| panic!("snapshot while the launch gate is locked"),
        held,
        |_| panic!("launch in progress")
    )?);
    drop(gate);
    assert!(commit_when_ready(
        &state,
        Install::Update { allowed_game: 0 },
        |_| Ok(false),
        take(),
        |file| {
            assert_eq!(fs::read(file)?, b"verified");
            Ok(())
        }
    )?);
    assert!(!path.exists());
    fs::write(&path, b"modified")?;
    assert!(!commit_when_ready(
        &state,
        Install::Update { allowed_game: 123 },
        |allowed| {
            assert_eq!(allowed, 123);
            Ok(true)
        },
        staged(),
        |_| panic!()
    )?);
    assert!(!reusable(
        state.held_update.lock().unwrap().as_ref().unwrap(),
        &pkg
    ));
    drop(take());
    assert!(!path.exists());
    fs::write(&path, b"verified")?;
    assert!(commit_when_ready(
        &state,
        Install::Now,
        |_| panic!("repair"),
        staged(),
        |_| Ok(())
    )?);
    Ok(())
}

#[test]
fn legacy_receipts_cannot_authorize_new_packages_or_other_hosts() {
    let rows: Vec<Value> = serde_json::from_slice(include_bytes!("legacy-receipts.json")).unwrap();
    let mut row = rows[0].clone();
    let pkg = verify(&row, [0; 3]).unwrap();
    assert!(pkg.v < FIRST_V2 && installed() >= FIRST_V2);
    let tag = row["tag_name"].as_str().unwrap();
    let message = format!("{REPO}|{tag}|{FILE}|sha256:{}", pkg.hash);
    let signature = row["body"]
        .as_str()
        .unwrap()
        .split_once("launcher-signature:")
        .unwrap()
        .1
        .split_once(" -->")
        .unwrap()
        .0;
    assert!(verify_signature(false, message.as_bytes(), signature).is_none());
    row["assets"][0]["browser_download_url"] = json!("https://example.org/GTA5RP-Launcher.exe");
    assert!(verify(&row, [0; 3]).is_none());
    row["tag_name"] = json!("v0.9.20");
    row["assets"][0]["browser_download_url"] = json!(format!(
        "https://github.com/{REPO}/releases/download/v0.9.20/{FILE}"
    ));
    assert!(verify(&row, [0; 3]).is_none());
}

#[test]
fn versions() {
    let pack = |v| Package {
        v,
        url: String::new(),
        hash: String::new(),
        size: 1,
    };
    let releases = [[0, 8, 56], [0, 8, 59], [0, 8, 57], [0, 9, 0]];
    assert_eq!(
        previous(releases.into_iter().map(pack), [0, 8, 59])
            .unwrap()
            .v,
        [0, 8, 57]
    );
    assert!(previous(releases.into_iter().map(pack), [0, 8, 56]).is_none());
    assert!(version("v0.8.0").unwrap() < installed());
    assert!(version("v0.7.5").unwrap() < installed());
    assert!(version("v0.8.0-beta").is_none());
    assert!(version("v0.08.0").is_none())
}
#[test]
#[ignore]
fn github() {
    let mut release: Value = client()
        .get(format!(
            "https://api.github.com/repos/{REPO}/releases/tags/v0.8.0"
        ))
        .send()
        .unwrap()
        .json()
        .unwrap();
    assert!(verify(&release, [0, 7, 5]).is_some());
    release["assets"][0]["digest"] = json!(format!("sha256:{}", "0".repeat(64)));
    assert!(verify(&release, [0, 7, 5]).is_none());
}
