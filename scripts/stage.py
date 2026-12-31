"""Stage only verified release files in a new directory, one product per release."""
import hashlib
import json
import shutil
import sys
from pathlib import Path
from zipfile import ZipFile, ZipInfo

npm, plugin, out = map(Path, sys.argv[1:])
out.mkdir()
for product in ("cli", "mcp", "obsidian"):
    dest = out / product
    dest.mkdir()
    version = json.loads(Path("packages", product, "package.json").read_bytes())["version"]
    if product == "obsidian":
        with ZipFile(dest / f"itholds-obsidian-{version}.zip", "x") as archive:
            for source in sorted(plugin.iterdir()):
                target = dest / source.name
                shutil.copyfile(source, target)
                entry = ZipInfo(f"itholds/{source.name}")
                entry.external_attr = 0o100644 << 16
                archive.writestr(entry, target.read_bytes())
        with ZipFile(archive.filename) as check:
            if check.namelist() != [f"itholds/{p.name}" for p in sorted(plugin.iterdir())]:
                raise SystemExit("Unexpected plugin zip contents")
            for source in plugin.iterdir():
                if check.read(f"itholds/{source.name}") != source.read_bytes():
                    raise SystemExit("Plugin zip mismatch")
    else:
        binary = "itholds" if product == "cli" else "itholds-mcp"
        shutil.copyfile(npm / f"{binary}-{version}.tgz", dest / f"{binary}-{version}.tgz")
    files = sorted(dest.iterdir())
    (dest / "SHA256SUMS").write_text("".join(
        f"{hashlib.sha256(p.read_bytes()).hexdigest()}  {p.name}\n" for p in files))
