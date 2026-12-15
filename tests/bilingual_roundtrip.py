"""Real headless Godot UI checks + two exports from the packaged HTML event adapter."""
from pathlib import Path
import os
import shutil
import subprocess
import sys
import tempfile

root = Path(__file__).resolve().parents[1]
engine = os.environ.get("GODOT_BIN") or shutil.which("godot") or shutil.which("godot4")
if not engine:
    raise SystemExit("UNVERIFIED: Godot binary missing")

with tempfile.TemporaryDirectory(prefix="motionnotch-languages-") as path:
    directory = Path(path)
    game = directory / "game"
    shutil.copytree(root / "godot", game, ignore=shutil.ignore_patterns(".godot"))
    env = dict(os.environ)
    for name in ("DATA", "CACHE", "CONFIG"):
        env["XDG_" + name + "_HOME"] = str(directory / name.lower())
    result = subprocess.run(
        [engine, "--headless", "--path", str(game), "--script", "res://tests/test_locale.gd"],
        env=env, capture_output=True, text=True, timeout=30,
    )
    log = result.stdout + result.stderr
    print(log, end="", flush=True)
    if result.returncode or "0 failures" not in log or "ERROR:" in log:
        raise SystemExit(result.returncode or 1)
    subprocess.run(["node", "tests/bilingual_dom.cjs", path], cwd=root, check=True, timeout=30)
    sample = (root / "examples/reordered.forgeframe.json").read_bytes()
    for locale in ("zh-CN", "en"):
        export = directory / (locale + ".json")
        if export.read_bytes() != sample:
            raise SystemExit("Export differs from the reference example: " + locale)
        print("Replaying the " + locale + " editor export in Godot", flush=True)
        subprocess.run(
            [sys.executable, "tests/event_roundtrip.py", "--check-export", str(export)],
            cwd=root, check=True, timeout=45,
        )
