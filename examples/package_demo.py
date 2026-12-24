"""Package the public demo and license from an explicit list of files."""
from pathlib import Path
import zipfile
from build_demo import BASE, HERE, build

def package():
    build()
    outdir = BASE / "dist"
    if outdir.is_symlink():
        raise ValueError("Unexpected output directory")
    target = outdir / "Agent-Kanban-0.13.3-Demo"
    target.mkdir(parents=True,exist_ok=True)
    if target.is_symlink() or target.resolve().parent != outdir.resolve():
        raise ValueError("Unexpected demo output location")
    files = (BASE / "demo.html", HERE / "sample-data.json", HERE / "README.md", BASE / "LICENSE")
    archive = target.parent / (target.name + ".zip")
    if archive.is_symlink():
        raise ValueError("Expected regular ZIP file")
    with zipfile.ZipFile(archive, "w", compression=zipfile.ZIP_DEFLATED) as out:
        for source in files:
            dest = target / source.name
            if dest.is_symlink() or source.is_symlink():
                raise ValueError("Unexpected file link")
            content = source.read_bytes()
            dest.write_bytes(content)
            entry = zipfile.ZipInfo(source.name, (2025, 4, 18, 9, 0, 0))
            entry.compress_type = zipfile.ZIP_DEFLATED
            out.writestr(entry,content)
    with zipfile.ZipFile(archive) as z:
        assert z.testzip() is None
        assert set(z.namelist()) == {f.name for f in files}
    return archive


if __name__ == "__main__":
    print(package())
