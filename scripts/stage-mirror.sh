# Template for Publish-UpdateMirror.ps1. All substituted paths are generated locally.
set -eu
cd /srv/gta5rp-updates
exec 9>.stage.lock
flock -n 9
dest=$PWD/launcher/v1
test -d "$dest"
cd '@INCOMING@'
test -f '@TAG@/GTA5RP-Launcher.exe'
check() {
    sha256sum --check --strict - <<'CHECKSUMS'
@CHECKS@
CHECKSUMS
}
check
# Refuse to move the index backwards or silently replace an existing version.
latest=$(find "$dest" -mindepth 1 -maxdepth 1 -type d -name 'v[0-9]*' -printf '%f\n' | sort -V | tail -n1)
if [ -n "$latest" ]; then printf '%s\n' "$latest" '@TAG@' | sort -V -C; fi
file=GTA5RP-Launcher.exe
for tag in v*/; do
    tag=${tag%/}
    test -f "$tag/$file"
    if [ -e "$dest/$tag" ]; then cmp "$tag/$file" "$dest/$tag/$file"; fi
done
for tag in v*/; do
    tag=${tag%/}
    if [ -d "$dest/$tag" ]; then
        unlink "$tag/$file"
        rmdir "$tag"
    else
        chmod 755 "$tag"
        chmod 644 "$tag/$file"
        mv -T "$tag" "$dest/$tag"
    fi
done
chmod 644 index.json
mv -T index.json "$dest/index.json"
cd "$dest"
check
# Promote the direct download atomically, using the same verified file as the updater.
if [ ! "$dest/@TAG@/$file" -ef "$dest/$file" ]; then
    ln "$dest/@TAG@/$file" "$dest/../../@INCOMING@/$file"
    mv -T "$dest/../../@INCOMING@/$file" "$dest/$file"
fi
rmdir ../../@INCOMING@
