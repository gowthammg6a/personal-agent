"""Local launcher for the prebuilt frontend. Run with py start.py on Windows."""
import argparse
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import sys
import venv

ROOT = Path(__file__).resolve().parent
ENV = ROOT / ".venv"
PYTHON = ENV / ("Scripts/python.exe" if os.name == "nt" else "bin/python")


def ensure_pip():
    """Bootstrap pip inside this project's environment, including interrupted installs."""
    python = [str(PYTHON), "-I"]
    probe = subprocess.run(
        python + ["-c", "import sys; sys.exit(sys.prefix == sys.base_prefix or sys.version_info < (3, 11))"]
    )
    if probe.returncode:
        raise SystemExit("This .venv cannot run Python 3.11+. Close the server, rename .venv "
                         "to .venv-backup and run py start.py again. Keep .env unchanged.")
    check = python + ["-m", "pip", "--version"]
    if subprocess.run(check, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0:
        return False
    print("Setting up pip inside .venv using Python's bundled installer...", flush=True)
    result = subprocess.run(python + ["-m", "ensurepip", "--upgrade", "--default-pip"])
    if result.returncode or subprocess.run(check).returncode:
        raise SystemExit("Could not restore pip in .venv. Repair your Python installation with "
                         "pip enabled, then rename .venv to .venv-backup and run py start.py. "
                         "Keep .env unchanged.")
    return True


def main():
    parser = argparse.ArgumentParser(description="Start Personal Agent on this computer")
    parser.add_argument("--setup-only", action="store_true", help="Install dependencies, then exit")
    parser.add_argument("--repair", action="store_true", help="Run dependency installation again")
    options = parser.parse_args()
    if sys.version_info < (3, 11):
        raise SystemExit("Use Python 3.11 or newer. Python 3.12 is recommended.")
    os.chdir(ROOT)
    if not (ROOT / "requirements.txt").is_file() or not (ROOT / "backend/main.py").is_file():
        raise SystemExit("Put start.py inside Personal-Agent next to requirements.txt, then run py start.py.")
    if not (ROOT / ".env").exists():
        shutil.copyfile(ROOT / ".env.example", ROOT / ".env")
        print("Created .env. Add the Supabase URL and publishable key for sign-in. Add GEMINI_API_KEY for chat.", flush=True)
    if not PYTHON.is_file() or not (ENV / "pyvenv.cfg").is_file():
        print("Creating a private Python environment...", flush=True)
        venv.create(ENV, with_pip=False)
    repaired = ensure_pip()
    fingerprint = hashlib.sha256((ROOT / "requirements.txt").read_bytes()).hexdigest()
    stamp = ENV / "pa-requirements.sha256"
    if repaired or options.repair or not stamp.exists() or stamp.read_text() != fingerprint:
        stamp.unlink(missing_ok=True)
        subprocess.run([str(PYTHON), "-I", "-m", "pip", "install", "-r", "requirements.txt"], check=True)
        subprocess.run([str(PYTHON), "-I", "-m", "pip", "check"], check=True)
        stamp.write_text(fingerprint)
    if options.setup_only:
        print("Installation complete.")
        return
    if not (ROOT / "frontend/dist/index.html").is_file():
        raise SystemExit("Missing frontend build. Run npm.cmd ci followed by npm.cmd run build.")
    print("When Uvicorn is ready, open http://127.0.0.1:8000/ in your browser. Ctrl+C stops the server.", flush=True)
    result = subprocess.run([str(PYTHON), "-m", "uvicorn", "backend.main:app",
                             "--host", "127.0.0.1", "--port", "8000", "--no-access-log"])
    raise SystemExit(result.returncode)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass
    except subprocess.CalledProcessError as exc:
        raise SystemExit(f"Installation failed (exit {exc.returncode}). Read the first error above and see README.md.")
