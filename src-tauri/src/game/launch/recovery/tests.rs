use super::*;
use std::{
    cell::{Cell, RefCell},
    collections::BTreeMap,
};

#[derive(Default)]
struct Profile {
    values: RefCell<BTreeMap<String, RegValue>>,
    fail: Cell<Option<&'static str>>,
}

fn copy(value: &RegValue) -> RegValue {
    RegValue {
        vtype: value.vtype.clone(),
        bytes: value.bytes.clone(),
    }
}

impl Store for Profile {
    fn read(&self, name: &str) -> io::Result<Option<RegValue>> {
        Ok(self.values.borrow().get(name).map(copy))
    }

    fn write(&self, name: &str, value: Option<&RegValue>) -> io::Result<()> {
        if self.fail.get() == Some(name) {
            return Err(io::ErrorKind::PermissionDenied.into());
        }
        let mut values = self.values.borrow_mut();
        if let Some(value) = value {
            values.insert(name.to_owned(), copy(value));
        } else {
            values.remove(name);
        }
        Ok(())
    }
}

fn settings() -> [(&'static str, String); 5] {
    [
        ("launch2.ip", "mirror.gta5rp.com".into()),
        ("launch2.port", "22005".into()),
        ("rage_path", r"C:\RAGE".into()),
        ("game_v_path", r"D:\Games\GTA".into()),
        ("type", "steam".into()),
    ]
}

fn profile() -> Result<Profile> {
    let p = Profile::default();
    p.write("launch2.ip", Some(&"old.gta5rp.com".to_reg_value()))?;
    p.write("game_v_path", Some(&r"E:\Игры\GTA V".to_reg_value()))?;
    p.write("type", Some(&123u32.to_reg_value()))?;
    p.write("launch.login", Some(&"untouched".to_reg_value()))?;
    Ok(p)
}

// Persist only the prefix that would have reached the registry before process death.
fn interrupted(count: usize) -> Result<Profile> {
    let current = profile()?;
    let saved = profile()?;
    transaction(&current, &settings(), || {
        saved.write(JOURNAL, current.read(JOURNAL)?.as_ref())?;
        for name in FIELDS.into_iter().take(count) {
            saved.write(name, current.read(name)?.as_ref())?;
        }
        Ok(())
    })?;
    assert!(current.read(JOURNAL)?.is_none());
    assert_eq!(current.read("type")?, Some("steam".to_reg_value()));
    Ok(saved)
}

#[test]
fn every_crash_boundary_is_reversible_and_idempotent() -> Result<()> {
    for count in 0..=5 {
        let p = interrupted(count)?;
        recover(&p, || Ok(()))?;
        recover(&p, || panic!("no marker left"))?;
        assert_eq!(p.values, profile()?.values);
    }
    Ok(())
}

#[test]
fn edited_deleted_and_retyped_values_survive_recovery() -> Result<()> {
    let p = interrupted(5)?;
    p.write("game_v_path", Some(&r"F:\Custom".to_reg_value()))?;
    p.write("launch2.ip", None)?;
    let mut typed = p.read("type")?.unwrap();
    typed.vtype = REG_BINARY;
    p.write("type", Some(&typed))?;
    assert!(recover(&p, || Ok(())).is_err());
    assert_eq!(p.read("type")?, Some(typed));
    assert_eq!(p.read("game_v_path")?, Some(r"F:\Custom".to_reg_value()));
    for name in ["launch2.ip", "launch2.port", "rage_path", JOURNAL] {
        assert!(p.read(name)?.is_none());
    }
    Ok(())
}

#[test]
fn crash_does_not_replay_unrecognized_values() -> Result<()> {
    let p = interrupted(5)?;
    let mut changes = decode(&p.read(JOURNAL)?.unwrap())?;
    changes[0].before = Prior::Unsupported;
    p.write(JOURNAL, Some(&encode(&changes)?))?;
    let observed = p.read("launch2.ip")?;
    assert!(recover(&p, || Ok(())).is_err());
    assert_eq!(p.read("launch2.ip")?, observed);
    assert!(p.read(JOURNAL)?.is_none());
    Ok(())
}

#[test]
fn deleting_an_unsupported_original_is_still_a_conflict() -> Result<()> {
    let p = interrupted(5)?;
    let mut changes = decode(&p.read(JOURNAL)?.unwrap())?;
    changes[0].before = Prior::Unsupported;
    p.write(JOURNAL, Some(&encode(&changes)?))?;
    p.write("launch2.ip", None)?;
    assert!(recover(&p, || Ok(())).is_err());
    assert!(p.read("launch2.ip")?.is_none());
    assert!(p.read(JOURNAL)?.is_none());
    Ok(())
}

#[test]
fn failure_before_start_and_during_rollback_is_retryable() -> Result<()> {
    for name in [JOURNAL, "launch2.port", "game_v_path"] {
        let p = profile()?;
        p.fail.set(Some(name));
        assert!(transaction(&p, &settings(), || panic!("unexpected start")).is_err());
        assert_eq!(p.values, profile()?.values);
    }
    let p = interrupted(5)?;
    assert!(recover(&p, || anyhow::bail!("busy")).is_err());
    assert_eq!(p.values, interrupted(5)?.values);
    p.fail.set(Some("game_v_path"));
    assert!(recover(&p, || Ok(())).is_err());
    assert!(p.read(JOURNAL)?.is_some());
    assert_eq!(p.read("type")?, Some(123u32.to_reg_value()));
    p.fail.set(None);
    recover(&p, || Ok(()))?;
    assert_eq!(p.values, profile()?.values);
    Ok(())
}

#[test]
fn cancellation_preserves_concurrent_edits_and_does_not_journal_unknown_data() -> Result<()> {
    let p = profile()?;
    p.write("launch2.ip", Some(&"private".to_reg_value()))?;
    assert!(transaction(&p, &settings()[..4], || {
        let marker = p.read(JOURNAL)?.unwrap();
        let body = String::from_utf8_lossy(&marker.bytes);
        assert!(!body.contains("private") && !body.contains("untouched"));
        p.write("rage_path", Some(&r"D:\Manual".to_reg_value()))?;
        anyhow::bail!("cancelled")
    })
    .is_err());
    assert_eq!(p.read("launch2.ip")?, Some("private".to_reg_value()));
    assert_eq!(p.read("rage_path")?, Some(r"D:\Manual".to_reg_value()));
    assert_eq!(p.read("type")?, Some(123u32.to_reg_value()));
    assert!(p.read(JOURNAL)?.is_none());
    Ok(())
}

#[test]
fn corrupted_future_and_forged_records_cannot_write_settings() -> Result<()> {
    let p = interrupted(5)?;
    let original = p.read(JOURNAL)?.unwrap();
    let mut corrupt = copy(&original);
    corrupt.bytes[0] ^= 1;
    let mut future = copy(&original);
    future.bytes[33] = b'2';
    let hash = Sha256::digest(&future.bytes[32..]);
    future.bytes[..32].copy_from_slice(&hash);
    let mut forged = decode(&original)?;
    forged[3].before = Prior::Text(r"\\server\share".into());
    for invalid in [corrupt, future, encode(&forged)?, encode(&forged[..2])?] {
        p.write(JOURNAL, Some(&invalid))?;
        assert!(recover(&p, || panic!("invalid marker")).is_err());
        assert!(transaction(&p, &settings(), || panic!("marker overwritten")).is_err());
        assert_eq!(p.read(JOURNAL)?, Some(invalid));
        p.write(JOURNAL, Some(&original))?;
        assert_eq!(p.values, interrupted(5)?.values);
    }
    Ok(())
}
