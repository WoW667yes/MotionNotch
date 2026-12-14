#!/usr/bin/env python3
"""Optional real-engine contract gate. Set GODOT_BIN to a Godot 4.3+ executable.

No downloads are performed by this test. A missing Godot binary is an explicit
skip, never reported as an engine validation pass.
"""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile


ROOT = Path(__file__).resolve().parents[1]
binary = os.environ.get("GODOT_BIN") or shutil.which("godot") or shutil.which("godot4")
if not binary:
    print("SKIP: Godot 4.3+ executable unavailable; set GODOT_BIN for real engine tests.")
    sys.exit(0)
environment = os.environ.copy()
with tempfile.TemporaryDirectory(prefix="forgeframe-godot-test-") as temporary:
    for variable, directory in [("XDG_DATA_HOME", "data"), ("XDG_CONFIG_HOME", "config"), ("XDG_CACHE_HOME", "cache")]:
        environment[variable] = str(Path(temporary) / directory)
    # Test a clean unpacked copy, so success cannot depend on editor caches.
    project = Path(temporary) / "project"
    shutil.copytree(ROOT / "godot", project, ignore=shutil.ignore_patterns(".godot", "__pycache__"))
    for script in ["test_runtime.gd", "test_demo.gd"]:
        command = [binary, "--headless", "--path", str(project), "--script", "res://tests/" + script]
        result = subprocess.run(command, env=environment, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=60)
        print(result.stdout, end="")
        if result.returncode or "SCRIPT ERROR" in result.stdout or "0 failures" not in result.stdout:
            sys.exit(result.returncode or 1)
    print("PASS: runtime contracts and standalone demo startup under real Godot.")
