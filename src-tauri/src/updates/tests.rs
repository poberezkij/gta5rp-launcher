use super::*;
use super::{recovery::previous, staging::reusable};
use uuid::Uuid;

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
        mirror: None,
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
fn versions() {
    let pack = |v| Package {
        v,
        url: String::new(),
        hash: String::new(),
        size: 1,
        mirror: None,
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
