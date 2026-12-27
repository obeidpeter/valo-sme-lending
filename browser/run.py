"""Builds the demo and runs every browser suite. Usage: CHROME_BIN=… AXE_JS=… python3 browser/run.py [suite …]
Suites run three at a time. The loading suite runs alone, because other work would distort its timings."""

import os
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory

here = Path(__file__).resolve().parent
root = here.parent
logs = Path(os.getenv("VALO_LOGS")) if os.getenv("VALO_LOGS") else None
names = sys.argv[1:] or sorted(p.stem[5:] for p in here.glob("test_*.py"))
with TemporaryDirectory() as tmp:
    demo = Path(tmp) / "Valo-Demo.html"
    subprocess.run(["node", "bundle.mjs", str(demo)], cwd=root, check=True)
    # The optional 3D file sits beside the demo, exactly as it does in a download.
    if (root / "Valo-Tour.js").exists():
        (Path(tmp) / "Valo-Tour.js").write_bytes((root / "Valo-Tour.js").read_bytes())
    (Path(tmp) / "ethereum").symlink_to(root / "ethereum")

    def run(name, **extra):
        began = time.time()
        r = subprocess.run(
            [sys.executable, str(here / f"test_{name.split('@')[0]}.py")],
            env={**os.environ, "VALO_DEMO": str(demo), **extra},
            capture_output=True,
            text=True,
        )
        text = r.stdout + r.stderr
        if logs:
            logs.mkdir(parents=True, exist_ok=True)
            (logs / f"{name.replace('@', '-')}.txt").write_text(text)
        bad = [line for line in text.splitlines() if line.startswith("FAIL")] or (
            text.splitlines()[-6:] if r.returncode else []
        )
        print(
            f"{'ok  ' if not r.returncode else 'FAIL'} {name:16} {text.strip().splitlines()[-1] if text.strip() else 'no output'}  ({time.time() - began:.0f}s)",
            *bad,
            sep="\n     " if bad else "",
            flush=True,
        )
        return r.returncode

    jobs = [(n, {}) for n in names if n not in ("loading", "accessibility")]
    if "accessibility" in names:
        jobs += [
            ("accessibility@1440", {"VALO_WIDTH": "1440"}),
            ("accessibility@390", {"VALO_WIDTH": "390"}),
        ]
    with ThreadPoolExecutor(3) as pool:
        codes = list(pool.map(lambda j: run(j[0], **j[1]), jobs))
    if "loading" in names:
        codes.append(run("loading"))
sys.exit(1 if any(codes) else 0)
