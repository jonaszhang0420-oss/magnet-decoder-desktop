"""Produce a portable archive on the target OS, extract it and print the executable path."""
import argparse
import platform
import subprocess
import sys
import tarfile
import tempfile
import zipfile
from pathlib import Path

root = Path(__file__).resolve().parents[1]
destination = root / "dist"
destination.mkdir(exist_ok=True)
parser = argparse.ArgumentParser()
parser.add_argument("--skip-system-clipboard", action="store_true")
args = parser.parse_args()
system = {"win32": "win32", "darwin": "darwin", "linux": "linux"}[sys.platform]
arch = {"amd64": "x64", "x86_64": "x64", "arm64": "arm64", "aarch64": "arm64"}[platform.machine().lower()]
label = {"win32": "Windows", "darwin": "macOS", "linux": "Linux"}[system]
product = root / "build" / f"Magnet Decoder-{system}-{arch}"
name = f"MagnetDecoder-{label}-{arch}"
extension = ".tar.gz" if system == "linux" else ".zip"
archive = destination / (name + extension)
if not product.is_dir():
    raise SystemExit(f"Missing packaged app: {product}")

with tempfile.TemporaryDirectory(prefix="magnet-archive-", dir=root / "build") as work:
    unpacked = Path(work)
    if system == "darwin":
        bundle, = product.glob("*.app")
        subprocess.run(["codesign", "--force", "--deep", "--sign", "-", str(bundle)], check=True)
        subprocess.run(["codesign", "--verify", "--deep", "--strict", str(bundle)], check=True)
        subprocess.run(["ditto", "-c", "-k", "--sequesterRsrc", "--keepParent", str(bundle), str(archive)], check=True)
        subprocess.run(["ditto", "-x", "-k", str(archive), str(unpacked)], check=True)
        executable = unpacked / bundle.name / "Contents" / "MacOS" / "MagnetDecoder"
    elif system == "win32":
        with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED, compresslevel=5) as target:
            for source in sorted(product.rglob("*")):
                if source.is_file():
                    target.write(source, Path("MagnetDecoder") / source.relative_to(product))
        with zipfile.ZipFile(archive) as target:
            target.extractall(unpacked)
        executable = unpacked / "MagnetDecoder" / "MagnetDecoder.exe"
    else:
        with tarfile.open(archive, "w:gz", compresslevel=5) as target:
            target.add(product, arcname="MagnetDecoder")
        with tarfile.open(archive) as target:
            target.extractall(unpacked, filter="data")
        executable = unpacked / "MagnetDecoder" / "MagnetDecoder"
    command = ["node", str(root / "tools" / "smoke.cjs"), str(executable)]
    if args.skip_system_clipboard:
        command.append("--skip-system-clipboard")
    subprocess.run(command, cwd=root, check=True)
print(archive, flush=True)
