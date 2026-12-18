# SPDX-License-Identifier: Apache-2.0
"""Optional POSIX check of key states, with no network listener or existing DB."""
import itertools
import json
import subprocess
import sys
import tempfile
import time
from pathlib import Path

rows = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
matrix = set(itertools.product(("SET", "DEL"), (False, True), (False, True)))
if len(rows) != 8 or {(r["op"], r["landed"], r["replay"]) for r in rows} != matrix:
    raise ValueError("Expected exactly the eight model schedules")

with tempfile.TemporaryDirectory(prefix="redis-model-") as root:
    sock = Path(root) / "db.sock"
    with subprocess.Popen(["redis-server", "--port", "0", "--unixsocket", str(sock),
                           "--unixsocketperm", "700", "--dir", root, "--save", "",
                           "--appendonly", "no"], cwd=root, stdout=subprocess.DEVNULL) as db:
        try:
            for _ in range(250):
                if db.poll() is not None:
                    raise RuntimeError("Disposable Redis exited during start")
                if sock.exists():
                    break
                time.sleep(0.02)
            else:
                raise TimeoutError("Disposable Redis failed to start")

            def cmd(*args):
                return subprocess.check_output(["redis-cli", "-s", str(sock), "--raw", *args],
                                               timeout=3, text=True).rstrip("\n")

            if cmd("PING") != "PONG":
                raise RuntimeError("Unexpected response")
            for row in rows:
                original = ("SET", "key", "A") if row["op"] == "SET" else ("DEL", "key")
                cmd("SET", "key", "seed")
                if row["landed"]:
                    cmd(*original)
                before = cmd("GET", "key") or "absent"
                cmd("SET", "key", "B")
                seen = cmd("GET", "key")
                if row["replay"]:
                    cmd(*original)
                final = cmd("GET", "key") or "absent"
                if (before, seen, final) != (row["beforePeer"], row["observed"], row["final"]):
                    raise AssertionError((row, before, seen, final))
            print("8/8 key-state schedules matched, response loss was modeled.")
        finally:
            if db.poll() is None:
                db.terminate()
                try:
                    db.wait(timeout=3)
                except subprocess.TimeoutExpired:
                    db.kill()
                    db.wait()
