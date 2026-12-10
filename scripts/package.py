"""Package the reviewable plugin draft without dependencies or transient test data."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import hashlib
import shutil

root = Path(__file__).resolve().parents[1]
examples = root / "examples"
examples.mkdir(exist_ok=True)
for name in ("redline-example.html", "redline-example.json", "redline-example.pdf", "viewer-desktop.png", "viewer-mobile.png", "browser-results.json", "refinement.json"):
    source = root / "test-results" / name
    if source.is_file():
        shutil.copyfile(source, examples / name)
archive = root.parent / "discourse-redline-draft.zip"
excluded = {"node_modules", ".npm-cache", "test-results", ".git"}
files = sorted(p for p in root.rglob("*") if p.is_file() and not excluded.intersection(p.relative_to(root).parts))
with ZipFile(archive, "w", compression=ZIP_DEFLATED) as package:
    for path in files:
        package.write(path, "discourse-redline/" + path.relative_to(root).as_posix())
digest = hashlib.sha256(archive.read_bytes()).hexdigest()
archive.with_suffix(".zip.sha256").write_text(digest + "  " + archive.name + "\n", encoding="utf-8")
print(f"Packaged {len(files)} files: {archive} ({archive.stat().st_size:,} bytes)")
print(f"SHA-256 {digest}")
