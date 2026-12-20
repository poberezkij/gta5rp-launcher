#!/usr/bin/python3
"""Publish only signed releases from the public launcher repository."""
import base64
from functools import cache
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile

REPO = "poberezkij/gta5rp-launcher"
BASE = f"https://github.com/{REPO}/releases"
FILE = "GTA5RP-Launcher.exe"
ROOT = Path("/srv/gta5rp-updates/launcher/v1")
PUBLIC = "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEUSQ/eaRXSPj2FAGkD0fksNW59DcMIrt2oJLuIRwbaDUwh83LatMATcOs72XjwuYfDk5LHGjgnzALg/URvfdA9Q=="
CURL = ["/usr/bin/curl", "-q", "-fsS", "--proto", "=https", "--proto-redir", "=https",
        "--max-redirs", "4", "--connect-timeout", "8", "--max-time", "120"]


def version(tag):
    if not re.fullmatch(r"v[0-9]{1,9}\.[0-9]{1,9}\.[0-9]{1,9}", tag):
        raise ValueError("Unexpected release tag")
    parts = tuple(map(int, tag[1:].split(".")))
    if tag != "v%d.%d.%d" % parts:
        raise ValueError("Non-canonical tag")
    return parts


@cache
def verification_key():
    from cryptography.hazmat.primitives import serialization

    return serialization.load_der_public_key(base64.b64decode(PUBLIC))


def verify(text, signature):
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.asymmetric import ec, utils

    raw = base64.b64decode(signature, validate=True)
    if len(raw) != 64:
        raise ValueError("Invalid signature length")
    der = utils.encode_dss_signature(int.from_bytes(raw[:32], "big"), int.from_bytes(raw[32:], "big"))
    verification_key().verify(der, text.encode("ascii"), ec.ECDSA(hashes.SHA256()))


def read_index(path):
    if path.stat().st_size > 1024 * 1024:
        raise ValueError("Oversized index")
    envelope = json.loads(path.read_bytes())
    payload = envelope["payload"]
    verify(f"{REPO}|index-v1|{payload}", envelope["signature"])
    rows = json.loads(base64.b64decode(payload, validate=True))
    if not 1 <= len(rows) <= 30 or rows[0]["mirrored"] is not True:
        raise ValueError("Invalid release list")
    previous = None
    files = {}
    for row in rows:
        tag = row["tag_name"]
        current = version(tag)
        if previous is not None and current >= previous:
            raise ValueError("Unexpected release order")
        previous = current
        asset, = row["assets"]
        digest = asset["digest"]
        if (row["draft"] is not False or row["prerelease"] is not False
                or asset["browser_download_url"] != f"{BASE}/download/{tag}/{FILE}"
                or not re.fullmatch("sha256:[a-f0-9]{64}", digest)
                or not 0 < asset["size"] <= 200_000_000):
            raise ValueError("Invalid asset metadata")
        signature = row["body"].split("<!-- launcher-signature:", 1)[1].split(" -->", 1)[0]
        verify(f"{REPO}|{tag}|{FILE}|{digest}", signature)
        if row["mirrored"] is True:
            files[tag] = (asset["size"], digest[7:])
    return files


def check(path, expected):
    if path.is_symlink() or path.stat().st_size != expected[0]:
        raise ValueError("Wrong file size or type")
    with path.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != expected[1]:
            raise ValueError("SHA-256 mismatch")


def latest():
    target = subprocess.check_output(CURL + ["-I", "-o", "/dev/null", "-w", "%{redirect_url}",
                                             f"{BASE}/latest"], text=True)
    prefix = f"{BASE}/tag/"
    if not target.startswith(prefix):
        raise ValueError("Unexpected redirect")
    tag = target[len(prefix):]
    version(tag)
    return tag


def fetch(tag, name, path, limit):
    subprocess.run(CURL + ["-L", "--max-filesize", str(limit), "-o", str(path),
                           f"{BASE}/download/{tag}/{name}"], check=True)
    if path.stat().st_size > limit:
        raise ValueError("File too large")
    path.chmod(0o644)


def sync(root, tag, download=fetch):
    index = root / "index.json"
    current = read_index(index)
    installed = next(iter(current))
    if version(tag) < version(installed):
        raise ValueError("Refusing to downgrade the mirror")
    exe = root / tag / FILE
    alias = root / FILE
    with tempfile.TemporaryDirectory(dir=root, prefix=".stage-") as stage:
        staged = Path(stage)
        manifest = staged / "index.json"
        if tag != installed:
            download(tag, "index.json", manifest, 1024 * 1024)
            files = read_index(manifest)
            if next(iter(files)) != tag:
                raise ValueError("Wrong signed tag")
        else:
            files = current
        replacements = []
        for name, expected in files.items():
            target = root / name / FILE
            try:
                check(target, expected)
            except (FileNotFoundError, ValueError):
                candidate = staged / name
                download(name, FILE, candidate, expected[0])
                check(candidate, expected)
                replacements.append((candidate, target))
        # Do not publish a partial set when another download fails validation.
        for candidate, target in replacements:
            target.parent.mkdir(mode=0o755, exist_ok=True)
            candidate.replace(target)
        if tag == installed and not alias.is_symlink() and alias.is_file() and alias.samefile(exe):
            return
        os.link(exe, staged / FILE)
        if tag != installed:
            manifest.replace(index)
        (staged / FILE).replace(alias)
        print("Published", tag, files[tag][1])


if __name__ == "__main__":
    sync(ROOT, latest())
