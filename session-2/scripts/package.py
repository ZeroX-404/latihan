from pathlib import Path
import sys
from zipfile import ZIP_DEFLATED, ZipFile

PROJECT = Path(__file__).resolve().parents[1]
OUTPUT_DIR = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else PROJECT.parent / "outputs"
OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
ARCHIVE = OUTPUT_DIR / "web-exploitation-session-2.zip"
EXCLUDED_DIRS = {".git", ".venv", "__pycache__", ".pytest_cache", "instance"}
EXCLUDED_NAMES = {ARCHIVE.name}

with ZipFile(ARCHIVE, "w", compression=ZIP_DEFLATED, compresslevel=8) as archive:
    for path in PROJECT.rglob("*"):
        if not path.is_file() or path.name in EXCLUDED_NAMES:
            continue
        relative = path.relative_to(PROJECT)
        if any(part in EXCLUDED_DIRS for part in relative.parts):
            continue
        if path.suffix == ".pyc":
            continue
        archive.write(path, relative.as_posix())

print(ARCHIVE)
