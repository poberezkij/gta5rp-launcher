"""Build the local launcher map with the Python environment of the Graphify tool."""
import argparse
from collections import defaultdict
from io import BytesIO
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import tempfile

import networkx as nx
from importlib.metadata import version

if version("graphifyy") != "0.9.132":
    raise RuntimeError("Use the pinned Graphify environment from docs/development/graphify.md")

from graphify.exporters.html_large import to_large_html

ROOT = Path(__file__).resolve().parents[1]
SCOPE = ("src", "src-tauri/src", "src-tauri/build.rs", "src-tauri/portable.rs", "src-tauri/install.ps1")


def snapshot(revision, folder):
    commit = subprocess.check_output(
        ["git", "rev-parse", "--verify", "--end-of-options", revision + "^{commit}"], cwd=ROOT, text=True
    ).strip()
    archive = subprocess.check_output(["git", "archive", commit, "--", *SCOPE], cwd=ROOT)
    files = []
    with tarfile.open(fileobj=BytesIO(archive)) as tar:
        for member in tar:
            path = Path(member.name)
            if not member.isfile() or path.suffix not in {".ts", ".svelte", ".rs", ".ps1"}:
                continue
            if ".test." in path.name or path.name.endswith(".d.ts") or path.name == "tests.rs":
                continue
            tar.extract(member, folder, filter="data")
            files.append(member.name)
    return commit, files


def build(folder, revision):
    commit, files = snapshot(revision, folder)
    metrics = json.loads(subprocess.check_output(
        ["node", ROOT / "scripts/Architecture-Metrics.mjs", folder], cwd=ROOT
    ))
    env = {key: os.environ[key] for key in ("SystemRoot", "PATH", "TEMP", "TMP", "COMSPEC", "PATHEXT") if key in os.environ}
    env.update(GRAPHIFY_BACKEND="none", GRAPHIFY_NO_AUTO_REFRESH="1", PYTHONHASHSEED="0",
               HOME=str(folder), USERPROFILE=str(folder))
    subprocess.run([sys.executable, "-s", "-P", "-X", "utf8", "-m", "graphify", "update", "."],
                   cwd=folder, env=env, check=True)
    out = folder / "graphify-out"
    graph = nx.node_link_graph(json.loads((out / "graph.json").read_bytes()), edges="links")
    groups, labels = defaultdict(list), {}
    sources = set()
    for key, node in graph.nodes(data=True):
        group = node["community"]
        groups[group].append(key)
        labels[group] = node["community_name"]
        sources.add(node.get("source_file"))
    missing = sorted(set(files) - sources)
    if missing:
        raise RuntimeError(f"Files missing from graph: {missing}")
    # Graphify's Canvas view embeds the data and works without CDN requests.
    to_large_html(graph, groups, str(out / "graph.html"), community_labels=labels,
                  title=f"5RP Launcher · {commit[:12]}")
    summary = out / "GRAPH_REPORT.md"
    summary.write_text(summary.read_text("utf-8").replace(folder.name, f"5RP Launcher · {commit[:12]}", 1),
                       encoding="utf-8", newline="\n")
    report = {"commit": commit, "files": len(files), "graphify": graph.graph["graphify_version"],
              "nodes": len(graph), "edges": graph.number_of_edges(), "communities": len(groups),
              "frontend": metrics}
    (out / "metrics.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    target = ROOT / "graphify-out"
    saved = target / "snapshots" / commit
    saved.mkdir(parents=True, exist_ok=True)
    for name in ("graph.json", "graph.html", "GRAPH_REPORT.md", "metrics.json"):
        if not (saved / name).exists():
            shutil.copyfile(out / name, saved / name)
        shutil.copyfile(out / name, target / name)
    print(f"{commit[:12]} | {len(files)} files | {target / 'graph.html'}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("revision", nargs="?", default="HEAD")
    with tempfile.TemporaryDirectory(prefix="5rp-map-") as temp:
        build(Path(temp), parser.parse_args().revision)
