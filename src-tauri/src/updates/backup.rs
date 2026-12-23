//! Safe-mode recovery. Only two fixed local slots are eligible. Their receipts use
//! the same public key, version and digest verification as an online update.
use super::{cache, digest, verify, version, Package, Version};
use anyhow::{ensure, Context, Result};
use serde_json::Value;
use std::fs;
use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
use std::path::{Path, PathBuf};
use uuid::Uuid;

// Existing installations do not write receipts until 0.8.71. These are signed
// public release metadata, with the description and unrelated assets stripped.
const LEGACY: &[u8] = include_bytes!("legacy-receipts.json");
const RECEIPT: &str = "previous.json";
const EXE: &str = "previous.exe.bak";
const ALTERNATE: &str = "alternate";
const MAX_RECEIPT: u64 = 8192;

pub(super) fn dir() -> PathBuf {
    crate::folder().join("Backups")
}

pub(super) fn receipt(rows: &[Value], current: Version) -> Option<Value> {
    let row = rows
        .iter()
        .find(|r| r["tag_name"].as_str().and_then(version) == Some(current))?;
    let package = verify(row, [0; 3])?;
    let asset = row["assets"]
        .as_array()?
        .iter()
        .find(|a| a["browser_download_url"] == package.url)?;
    let signature = row["body"]
        .as_str()?
        .split_once("<!-- launcher-signature:")?
        .1
        .split_once(" -->")?
        .0;
    Some(serde_json::json!({
        "tag_name":row["tag_name"], "draft":false,"prerelease":false,
        "body":format!("<!-- launcher-signature:{signature} -->"),
        "assets":[{"browser_download_url":package.url, "digest":asset["digest"], "size":package.size}]
    }))
}

pub(super) fn exact_receipt(
    current: Version,
    fetch: impl FnOnce(&str) -> Result<Vec<Value>>,
) -> Option<Value> {
    let [a, b, c] = current;
    receipt(&fetch(&format!("v{a}.{b}.{c}")).ok()?, current)
}

fn store(dir: &Path, row: &Value) -> Result<()> {
    let path = dir.join(RECEIPT);
    let tmp = dir.join(format!("receipt-{}.tmp", Uuid::new_v4()));
    let mut file = fs::File::create_new(&tmp)?;
    let result = (|| -> Result<()> {
        serde_json::to_writer(&mut file, row)?;
        file.sync_all()?;
        drop(file);
        fs::rename(&tmp, path)?;
        Ok(())
    })();
    if result.is_err() {
        let _ = fs::remove_file(tmp);
    }
    result
}

fn regular(path: &Path) -> Result<fs::File> {
    let meta = path.symlink_metadata()?;
    ensure!(
        meta.is_file() && meta.file_attributes() & 0x400 == 0,
        "Недопустимый файл копии"
    );
    Ok(fs::OpenOptions::new().read(true).share_mode(1).open(path)?)
}

fn candidates(dir: &Path) -> Result<Vec<Value>> {
    let path = dir.join(RECEIPT);
    if path.try_exists()? {
        return Ok(vec![serde_json::from_slice(&cache::bounded(
            regular(&path)?,
            MAX_RECEIPT,
        )?)?]);
    }
    Ok(serde_json::from_slice(LEGACY)?)
}

fn check_directory(dir: &Path) -> Result<()> {
    let meta = dir.symlink_metadata()?;
    ensure!(
        meta.is_dir() && meta.file_attributes() & 0x400 == 0,
        "Недопустимая папка копии"
    );
    Ok(())
}

fn verified_slot(dir: &Path, current: Version) -> Result<Package> {
    check_directory(dir)?;
    let mut file = regular(&dir.join(EXE))?;
    let size = file.metadata()?.len();
    ensure!((1..=200_000_000).contains(&size));
    let hash = digest(&mut file)?;
    candidates(dir)?
        .iter()
        .filter_map(|row| verify(row, [0; 3]))
        .find(|p| p.v < current && p.size == size && p.hash == hash)
        .context("Не удалось подтвердить предыдущую версию")
}

// No pointer file to get out of sync. The highest eligible signed version
// wins. The original slot stays readable by launchers predating rotation.
fn latest(dir: &Path, current: Version) -> Option<(PathBuf, Package)> {
    [dir.to_path_buf(), dir.join(ALTERNATE)]
        .into_iter()
        .filter_map(|path| verified_slot(&path, current).ok().map(|pkg| (path, pkg)))
        .max_by_key(|(_, pkg)| pkg.v)
}

pub(super) fn lookup(dir: &Path, current: Version) -> Result<Package> {
    latest(dir, current)
        .map(|(_, pkg)| pkg)
        .context("Не удалось подтвердить предыдущую версию")
}

pub(super) fn rotate(
    dir: &Path,
    source: &Path,
    installed: Version,
    destination: Version,
    row: &Value,
) -> Result<()> {
    rotate_with(dir, source, installed, destination, row, store)
}

fn rotate_with(
    dir: &Path,
    source: &Path,
    installed: Version,
    destination: Version,
    row: &Value,
    write_receipt: impl FnOnce(&Path, &Value) -> Result<()>,
) -> Result<()> {
    ensure!(installed < destination);
    fs::create_dir_all(dir)?;
    check_directory(dir)?;
    let candidate = dir.join(format!("pending-{}", Uuid::new_v4()));
    fs::create_dir(&candidate)?;
    let exe = candidate.join(EXE);
    let result = (|| {
        write_receipt(&candidate, row)?;
        if fs::hard_link(source, &exe).is_err() {
            let mut input = regular(source)?;
            let mut output = fs::File::create_new(&exe)?;
            std::io::copy(&mut input, &mut output)?;
            output.sync_all()?;
        }
        let verified = verified_slot(&candidate, destination)?;
        ensure!(
            verified.v == installed,
            "Версия резервной копии не совпадает"
        );
        let active = latest(dir, destination);
        let target = match active {
            Some((_, pkg)) if pkg.v == installed && pkg.hash == verified.hash => return Ok(()),
            Some((slot, _)) if slot == dir => dir.join(ALTERNATE),
            _ => dir.to_path_buf(),
        };
        fs::create_dir_all(&target)?;
        check_directory(&target)?;
        // A locked EXE may have been skipped by lookup. Do not separate it
        // from its receipt while another process has exclusive access.
        if target.join(EXE).try_exists()? {
            regular(&target.join(EXE))?;
        }
        // A failure between these moves can only invalidate the inactive slot.
        fs::rename(candidate.join(RECEIPT), target.join(RECEIPT))?;
        fs::rename(&exe, target.join(EXE))?;
        Ok(())
    })();
    let _ = fs::remove_file(exe);
    let _ = fs::remove_file(candidate.join(RECEIPT));
    let _ = fs::remove_dir(candidate);
    result
}

pub(super) fn stage(dir: &Path, pkg: &Package, temp: &Path) -> Result<()> {
    let slot = [dir.to_path_buf(), dir.join(ALTERNATE)]
        .into_iter()
        .find(|path| {
            verified_slot(path, [u32::MAX; 3]).is_ok_and(|p| p.v == pkg.v && p.hash == pkg.hash)
        })
        .context("Резервная копия изменилась")?;
    let mut file = regular(&slot.join(EXE))?;
    ensure!(file.metadata()?.len() == pkg.size, "Размер копии изменился");
    let mut copy = fs::OpenOptions::new()
        .create_new(true)
        .read(true)
        .write(true)
        .share_mode(0)
        .open(temp)?;
    std::io::copy(&mut file, &mut copy)?;
    copy.sync_all()?;
    ensure!(
        copy.metadata()?.len() == pkg.size && digest(&mut copy)? == pkg.hash,
        "Резервная копия изменилась"
    );
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn missing_receipt_uses_only_the_exact_tag() -> Result<()> {
        let rows: Vec<Value> = serde_json::from_slice(LEGACY)?;
        let old = [0, 8, 66];
        let current: Vec<_> = (98..128)
            .map(|n| serde_json::json!({"tag_name":format!("v0.8.{n}")}))
            .collect();
        assert!(receipt(&current, old).is_none());
        let proof = exact_receipt(old, |tag| {
            assert_eq!(tag, "v0.8.66");
            Ok(rows
                .iter()
                .filter(|r| r["tag_name"] == tag)
                .cloned()
                .collect())
        })
        .unwrap();
        assert_eq!(verify(&proof, [0; 3]).unwrap().v, old);
        assert!(exact_receipt(old, |_| Ok(current)).is_none());
        assert!(exact_receipt(old, |_| anyhow::bail!("offline")).is_none());
        Ok(())
    }

    #[test]
    fn invalid_or_unwritable_new_pair_preserves_both_old_files() -> Result<()> {
        let dir = std::env::temp_dir().join(Uuid::new_v4().to_string());
        fs::create_dir(&dir)?;
        fs::write(dir.join(EXE), b"keep")?;
        fs::write(dir.join(RECEIPT), b"prior")?;
        let rows: Vec<Value> = serde_json::from_slice(LEGACY)?;
        let proof = receipt(&rows, [0, 8, 70]).unwrap();
        let src = dir.join("old.exe");
        fs::write(&src, b"wrong bytes")?;
        let blocked = rotate_with(&dir, &src, [0, 8, 70], [0, 9, 12], &proof, |_, _| {
            anyhow::bail!("denied")
        });
        assert_eq!(blocked.unwrap_err().to_string(), "denied");
        assert!(rotate(&dir, &src, [0, 8, 70], [0, 9, 12], &proof).is_err());
        assert_eq!(fs::read(dir.join(EXE))?, b"keep");
        assert_eq!(fs::read(dir.join(RECEIPT))?, b"prior");
        assert_eq!(fs::read_dir(&dir)?.count(), 3);
        fs::remove_dir_all(dir)?;
        Ok(())
    }

    #[test]
    #[ignore = "Needs two adjacent signed releases under GTA5RP_TEST_RELEASES"]
    fn rotate_signed_backups_offline() -> Result<()> {
        let releases =
            PathBuf::from(std::env::var_os("GTA5RP_TEST_RELEASES").context("test releases")?);
        let mut candidates = Vec::new();
        for entry in fs::read_dir(&releases)? {
            let entry = entry?;
            let tag = entry.file_name().to_string_lossy().into_owned();
            if let Some(v) = version(&tag) {
                if entry.path().join("index.json").is_file()
                    && entry.path().join(super::super::FILE).is_file()
                {
                    candidates.push((v, tag));
                }
            }
        }
        candidates.sort_unstable();
        let (latest_version, tag) = candidates.pop().context("missing newer release")?;
        let rows = super::super::feed::decode(&fs::read(releases.join(&tag).join("index.json"))?)
            .context("signed test index")?;
        let prior = rows
            .get(1)
            .and_then(|row| row["tag_name"].as_str())
            .context("previous tag")?;
        let old = version(prior).context("invalid previous tag")?;
        assert_eq!(rows[0]["tag_name"], tag);
        assert!(old < latest_version);
        let destination = [u32::MAX; 3];
        let dir = std::env::temp_dir().join(Uuid::new_v4().to_string());
        let src = |tag: &str| releases.join(tag).join(super::super::FILE);
        fs::create_dir(&dir)?;
        let older = dir.join("older.exe");
        let newer = dir.join("newer.exe");
        fs::copy(src(prior), &older)?;
        fs::copy(src(&tag), &newer)?;
        rotate(
            &dir,
            &older,
            old,
            destination,
            &receipt(&rows, old).unwrap(),
        )?;
        let proof = exact_receipt(latest_version, |requested| {
            assert_eq!(requested, tag);
            Ok(rows
                .iter()
                .filter(|r| r["tag_name"] == tag)
                .cloned()
                .collect())
        })
        .unwrap();
        assert!(rotate_with(
            &dir,
            &newer,
            latest_version,
            destination,
            &proof,
            |_, _| anyhow::bail!("denied")
        )
        .is_err());
        assert_eq!(lookup(&dir, destination)?.v, old);
        let locked = fs::OpenOptions::new()
            .read(true)
            .share_mode(0)
            .open(dir.join(EXE))?;
        assert!(rotate(&dir, &newer, latest_version, destination, &proof).is_err());
        drop(locked);
        assert_eq!(lookup(&dir, destination)?.v, old);
        rotate(&dir, &newer, latest_version, destination, &proof)?;
        let pkg = lookup(&dir, destination)?;
        assert_eq!(pkg.v, latest_version);
        assert_eq!(verified_slot(&dir, destination)?.v, old);
        assert_eq!(lookup(&dir, latest_version)?.v, old);
        let staged = dir.join("staged.download");
        stage(&dir, &pkg, &staged)?;
        assert!(super::super::matches_package(&staged, &pkg)?);
        fs::remove_file(dir.join(ALTERNATE).join(RECEIPT))?;
        assert_eq!(lookup(&dir, destination)?.v, old);
        fs::remove_dir_all(dir)?;
        Ok(())
    }

    #[test]
    fn legacy_signatures_and_receipt_round_trip() -> Result<()> {
        let rows: Vec<Value> = serde_json::from_slice(LEGACY)?;
        assert_eq!(rows.len(), 5);
        for row in &rows {
            let pkg = verify(row, [0; 3]).unwrap();
            let mut proof = receipt(&rows, pkg.v).unwrap();
            assert_eq!(verify(&proof, [0; 3]).unwrap().hash, pkg.hash);
            proof["body"] = Value::Null;
            assert!(verify(&proof, [0; 3]).is_none());
        }
        Ok(())
    }
    #[test]
    fn reject_invalid_backup_without_downloading() -> Result<()> {
        let dir = std::env::temp_dir().join(Uuid::new_v4().to_string());
        fs::create_dir(&dir)?;
        assert!(lookup(&dir, [0, 8, 71]).is_err());
        fs::write(dir.join("previous.exe.bak"), b"fake")?;
        assert!(lookup(&dir, [0, 8, 71]).is_err());
        fs::write(dir.join(RECEIPT), b"invalid")?;
        assert!(lookup(&dir, [0, 8, 71]).is_err());
        fs::remove_dir_all(dir)?;
        Ok(())
    }
    #[test]
    #[ignore = "Needs a signed previous release in GTA5RP_TEST_PREVIOUS"]
    fn restore_real_backup_offline() -> Result<()> {
        let src = std::env::var_os("GTA5RP_TEST_PREVIOUS").context("GTA5RP_TEST_PREVIOUS")?;
        let dir = std::env::temp_dir().join(Uuid::new_v4().to_string());
        fs::create_dir(&dir)?;
        let backup = dir.join("previous.exe.bak");
        let target = dir.join("launcher.exe");
        let temp = dir.join("staged.download");
        fs::copy(src, &backup)?;
        // A later EXE may have its own signed metadata beside the test file.
        // For the 0.8.70 transition exercise the embedded legacy receipts first.
        if lookup(&dir, super::super::installed()).is_err() {
            let index = std::env::var_os("GTA5RP_TEST_INDEX")
                .context("GTA5RP_TEST_INDEX for a newer backup")?;
            let rows =
                super::super::feed::decode(&fs::read(index)?).context("signed test index")?;
            let hash = digest(&mut fs::File::open(&backup)?)?;
            let pkg = rows
                .iter()
                .filter_map(|row| verify(row, [0; 3]))
                .find(|pkg| pkg.hash == hash)
                .context("Previous version missing in the signed test index")?;
            store(&dir, &receipt(&rows, pkg.v).unwrap())?;
        }
        let pkg = lookup(&dir, super::super::installed())?;
        assert!(lookup(&dir, pkg.v).is_err());
        let row = receipt(&candidates(&dir)?, pkg.v).unwrap();
        store(&dir, &row)?;
        let verified = lookup(&dir, super::super::installed())?;
        stage(&dir, &verified, &temp)?;
        fs::write(&target, b"working")?;
        super::super::replace_and_confirm(&target, &temp, &dir.join("replaced"), || {
            ensure!(super::super::matches_package(&target, &pkg)?);
            Ok(())
        })?;
        let mut bad = row.clone();
        bad["body"] = Value::Null;
        store(&dir, &bad)?;
        assert!(lookup(&dir, super::super::installed()).is_err());
        store(&dir, &row)?;
        use std::io::Write;
        fs::OpenOptions::new()
            .write(true)
            .open(&backup)?
            .write_all(b"bad")?;
        assert!(lookup(&dir, super::super::installed()).is_err());
        assert!(stage(&dir, &verified, &temp).is_err());
        assert!(super::super::matches_package(&target, &pkg)?);
        fs::remove_dir_all(dir)?;
        Ok(())
    }
}
