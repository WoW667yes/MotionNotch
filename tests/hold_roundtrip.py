"""Check actual SpriteFrames resource time and event boundaries in a clean Godot 4 copy."""
from hashlib import sha256
from pathlib import Path
import os, shutil, subprocess, sys, tempfile

root = Path(__file__).resolve().parents[1]
engine = os.environ.get('GODOT_BIN') or shutil.which('godot') or shutil.which('godot4')
if not engine:
    raise SystemExit('UNVERIFIED: Godot 4 binary not available')
if sys.argv[1:] not in ([], ['--resource-only']):
    raise SystemExit('Usage: python3 tests/hold_roundtrip.py [--resource-only]')
with tempfile.TemporaryDirectory(prefix='motionnotch-hold-') as tmp:
    d = Path(tmp)
    game = d/'game'
    shutil.copytree(root/'godot', game, ignore=shutil.ignore_patterns('.godot'))
    if not sys.argv[1:]:
        subprocess.run(['node', 'tests/hold_handoff.cjs', str(game)], cwd=root, check=True, timeout=35)
        files = sorted(game.glob('*-hold.json')) + sorted(game.glob('*-reuse.json'))
        assert len(files) == 4
        for file in files:
            print(file.name, sha256(file.read_bytes()).hexdigest(), flush=True)
        if (game/'en-hold.json').read_bytes() != (game/'zh-CN-hold.json').read_bytes():
            raise SystemExit('Mixed holds changed with UI language')
    env = {**os.environ, **{f'XDG_{kind}_HOME': str(d / kind.lower()) for kind in ('CACHE', 'DATA', 'CONFIG')}}
    out = subprocess.run([engine, '--headless', '--path', str(game), '--script', 'res://tests/test_holds.gd',
                          '--', *sys.argv[1:]], env=env, text=True, capture_output=True, timeout=35)
    log = out.stdout + out.stderr
    print(log, end='', flush=True)
    if out.returncode or 'ERROR:' in log or '0 failures' not in log:
        raise SystemExit(out.returncode or 1)
