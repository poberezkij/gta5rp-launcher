//! Safe-mode recovery. Only a fixed local backup is eligible. Its receipt uses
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

// Called only after successful activation and rotation of previous.exe.bak.
// A missing, stale or invalid receipt can never authorize a different file.
pub(super) fn store(dir: &Path, row: Option<&Value>) -> Result<()> {
    let path = dir.join(RECEIPT);
    let Some(row) = row else {
        if path.is_file() {
            fs::remove_file(path)?;
        }
        return Ok(());
    };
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

pub(super) fn lookup(dir: &Path, current: Version) -> Result<Package> {
    let mut file = regular(&dir.join("previous.exe.bak"))?;
    let size = file.metadata()?.len();
    ensure!((1..=200_000_000).contains(&size));
    let hash = digest(&mut file)?;
    candidates(dir)?
        .iter()
        .filter_map(|row| verify(row, [0; 3]))
        .find(|p| p.v < current && p.size == size && p.hash == hash)
        .context("Не удалось подтвердить предыдущую версию")
}

pub(super) fn stage(dir: &Path, pkg: &Package, temp: &Path) -> Result<()> {
    let mut file = regular(&dir.join("previous.exe.bak"))?;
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
            store(&dir, receipt(&rows, pkg.v).as_ref())?;
        }
        let pkg = lookup(&dir, super::super::installed())?;
        assert!(lookup(&dir, pkg.v).is_err());
        let row = receipt(&candidates(&dir)?, pkg.v).unwrap();
        store(&dir, Some(&row))?;
        let verified = lookup(&dir, super::super::installed())?;
        stage(&dir, &verified, &temp)?;
        fs::write(&target, b"working")?;
        super::super::replace_and_confirm(&target, &temp, &dir.join("replaced"), || {
            ensure!(super::super::matches_package(&target, &pkg)?);
            Ok(())
        })?;
        let mut bad = row.clone();
        bad["body"] = Value::Null;
        store(&dir, Some(&bad))?;
        assert!(lookup(&dir, super::super::installed()).is_err());
        store(&dir, Some(&row))?;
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
