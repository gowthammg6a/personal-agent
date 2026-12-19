"""Run Playwright against an isolated local API and temporary PostgreSQL data."""
from pathlib import Path
import os
import socket
import subprocess
import sys
import time

root = Path(__file__).resolve().parents[2]
os.chdir(root)
env = {**os.environ, "PYTHONPATH":str(root)}
processes = []
for port in (54321, 8090):
    with socket.socket() as probe:
        try:
            probe.bind(("127.0.0.1", port))
        except OSError:
            raise SystemExit(f"Port {port} is already in use. Stop that server before testing.")
try:
    for args in (["node","tests/browser/database.mjs"], [sys.executable,"tests/browser/server.py"]):
        processes.append(subprocess.Popen(args,env=env))
    for port in (54321,8090):
        for i in range(120):
            if any(p.poll() is not None for p in processes):
                raise SystemExit("Test server stopped early")
            try:
                with socket.create_connection(("127.0.0.1",port),timeout=0.5):
                    break
            except OSError:
                time.sleep(0.5)
        else:
            raise SystemExit(f"Test server on {port} did not start")
    subprocess.run([sys.executable,"scripts/smoke.py","http://127.0.0.1:8090"],check=True,timeout=60,env=env)
    for suite in ("checkauth","full","desk"):
        subprocess.run(["node",f"tests/browser/{suite}.mjs"],check=True,timeout=200,env=env)
finally:
    for proc in reversed(processes):
        if proc.poll() is None:
            proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait()
