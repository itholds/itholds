"""Check build outputs against an exact file list without extracting archives."""

import json
import re
import sys
import tarfile
from pathlib import Path


PACKAGES = Path("packages")
NOTICES = "THIRD-PARTY-NOTICES.txt"
LEGAL = {"LICENSE", NOTICES}
CANVAS = Path("apps/canvas")
ASSETS = LEGAL | {"app.js", "app.css", "index.html"}
SHARED = ("yaml", "zod")
SERVER = (
    "@modelcontextprotocol/sdk", "ajv", "ajv-formats", "fast-deep-equal",
    "fast-uri", "json-schema-traverse", "zod-to-json-schema",
)


def bundled_roots(package):
    base = PACKAGES / package
    graph = json.loads((base / "build-meta.json").read_bytes())
    if package == "obsidian":
        external = {item["path"] for output in graph["outputs"].values()
                    for item in output["imports"]}
        # Node modules load only when a desktop user opens a local canvas.
        if external != {"obsidian", "child_process", "fs"}:
            raise SystemExit(f"Unexpected plugin imports: {external}")
    roots = {}
    for source in graph["inputs"]:
        path = (base / source).resolve(strict=True)
        modules = next((p for p in path.parents if p.name == "node_modules"), None)
        if modules is None:
            if not path.is_relative_to(PACKAGES.resolve()):
                raise SystemExit(f"Unexpected build input: {source}")
            continue
        parts = path.relative_to(modules).parts
        name = "/".join(parts[:2]) if parts[0].startswith("@") else parts[0]
        root = modules / name
        if roots.setdefault(name, root) != root:
            raise SystemExit(f"Duplicate dependency: {name}")
    return roots


def notice_entry(root, name):
    meta = json.loads((root / "package.json").read_bytes())
    if meta["name"] != name:
        raise SystemExit(f"Unexpected dependency at {root}")
    if any(p.name.upper().startswith("NOTICE") for p in root.iterdir()):
        raise SystemExit(f"Review supplemental notice in {root}")
    text = (root / "LICENSE").read_bytes()
    if not text.strip():
        raise SystemExit(f"Empty license at {root}")
    heading = f"{name} {meta['version']} ({meta['license']})"
    return heading.encode() + b"\n\n" + text + (b"" if text.endswith(b"\n") else b"\n")


def notices(package):
    roots = bundled_roots(package)
    expected = SHARED + (SERVER if package == "mcp" else ())
    if set(roots) != set(expected):
        raise SystemExit(f"Changed bundle dependencies: {set(roots) ^ set(expected)}")
    entries = [notice_entry(roots[name], name) for name in expected]
    return b"Third-party notices\n\n" + b"\n".join(entries)


def verify_metadata():
    for package, name in (("cli", "@itholds/cli"), ("mcp", "@itholds/mcp"), ("obsidian", "itholds-obsidian")):
        base = PACKAGES / package
        meta = json.loads((base / "package.json").read_bytes())
        version = meta["version"]
        if meta["name"] != name or not re.fullmatch(r"(0|[1-9][0-9]*)(\.(0|[1-9][0-9]*)){2}", version):
            raise SystemExit(f"Unexpected package name or version in {base}")
        if package == "obsidian":
            manifest = json.loads((base / "manifest.json").read_bytes())
            versions = json.loads((base / "versions.json").read_bytes())
            minimum = json.loads(Path("node_modules/obsidian-min/package.json").read_bytes())["version"]
            if (manifest["id"] != "itholds" or manifest["version"] != version or
                    manifest["isDesktopOnly"] is not True or manifest["minAppVersion"] != minimum or
                    versions.get(version) != minimum):
                raise SystemExit("Check desktop plugin compatibility metadata")
            bundle = base / "main.js"
        else:
            binary = "itholds" if package == "cli" else "itholds-mcp"
            bundle = base / f"dist/{binary}.cjs"
            if (meta.get("private") or meta["bin"] != {binary: f"dist/{binary}.cjs"} or
                    meta["repository"]["url"] != "git+https://github.com/itholds/itholds.git" or
                    meta["repository"]["directory"] != str(base) or
                    meta["publishConfig"] != {"access": "public", "registry": "https://registry.npmjs.org/"} or
                    any(meta.get(k) for k in ("dependencies", "optionalDependencies", "peerDependencies")) or
                    set(meta["scripts"]) != {"build", "test", "check", "prepack"}):
                raise SystemExit(f"Check publication metadata in {base}")
        data = bundle.read_bytes()
        if package == "mcp" and any(x in data for x in (b"create_claim", b"add_link", b"--write", b"ITHOLDS_SOURCE_WRITES")):
            raise SystemExit("Legacy direct writes in release bundle")
        if any(x in data for x in (str(Path.cwd()).encode(), b"/Users/", b"/home/", b"sourceMappingURL=")):
            raise SystemExit(f"Local path or source map in {bundle}")


def verify_licenses():
    license_text = (PACKAGES / "cli" / "LICENSE").read_bytes()
    if not license_text.startswith(b"MIT License\n\nCopyright (c) 2026 Itholds\n"):
        raise SystemExit("Check the first-party MIT license and attribution")
    for package in ("cli", "mcp", "obsidian"):
        base = PACKAGES / package
        if json.loads((base / "package.json").read_bytes()).get("license") != "MIT":
            raise SystemExit(f"Missing MIT metadata in {base}")
        compare(base / "LICENSE", license_text)
        compare(base / NOTICES, notices(package))


def compare(source, data):
    if source.is_symlink() or not source.is_file() or source.read_bytes() != data:
        raise SystemExit(f"Missing, linked or different build input: {source}")


def verify_archive(archive, package, binary, packer):
    expected = LEGAL | {"package.json", "README.md", f"dist/{binary}.cjs"}
    if package == "cli":
        expected.update(f"dist/canvas/{name}" for name in ASSETS)
        for folder in (CANVAS / "dist", PACKAGES / "cli/dist/canvas"):
            if folder.is_symlink() or {p.name for p in folder.iterdir()} != ASSETS:
                raise SystemExit(f"Unexpected canvas distribution in {folder}")
        compare(CANVAS / "LICENSE", (PACKAGES / "cli/LICENSE").read_bytes())
        for name in ASSETS:
            data = (CANVAS / "dist" / name).read_bytes()
            if not data or any(marker in data for marker in
                               (str(Path.cwd()).encode(), b"/Users/", b"/home/", b"sourceMappingURL=")):
                raise SystemExit(f"Check offline canvas asset {name}")
            if name in LEGAL | {"index.html"}:
                compare(CANVAS / name, data)
            compare(CANVAS / "dist" / name, data)
            compare(PACKAGES / "cli/dist/canvas" / name, data)
    with tarfile.open(archive, "r:gz") as bundle:
        for member in bundle:
            path = member.name.removeprefix("package/")
            if member.name != f"package/{path}" or not member.isfile() or path not in expected:
                raise SystemExit(f"{archive}: unexpected entry {member.name!r}")
            expected.remove(path)
            mode = 0o755 if path == f"dist/{binary}.cjs" else 0o644
            if member.mode != mode:
                raise SystemExit(f"{archive}: unexpected mode on {path}")
            source = PACKAGES / package / path
            data = bundle.extractfile(member).read()
            if path == "package.json" and packer == "bun":
                # Bun resolves workspace devDependencies when packing.
                version = json.loads((PACKAGES / "engine/package.json").read_bytes())["version"]
                if data != source.read_bytes().replace(b"workspace:*", version.encode()):
                    raise SystemExit(f"{archive}: unexpected packed manifest")
            else:
                compare(source, data)
    if expected:
        raise SystemExit(f"{archive}: missing {sorted(expected)}")


def verify_plugin(directory):
    expected = LEGAL | {"main.js", "manifest.json", "styles.css"}
    if directory.is_symlink() or {p.name for p in directory.iterdir()} != expected:
        raise SystemExit(f"{directory}: expected only {sorted(expected)}")
    for name in expected:
        entry = directory / name
        if entry.is_symlink() or not entry.is_file():
            raise SystemExit(f"{entry}: expected regular file")
        compare(Path("packages/obsidian", name), entry.read_bytes())


if __name__ == "__main__":
    if len(sys.argv) != 5 or sys.argv[1] not in ("npm", "bun"):
        raise SystemExit("Usage: verify-artifacts.py npm|bun CLI.tgz MCP.tgz PLUGIN_DIRECTORY")
    verify_metadata()
    verify_licenses()
    verify_archive(sys.argv[2], "cli", "itholds", sys.argv[1])
    verify_archive(sys.argv[3], "mcp", "itholds-mcp", sys.argv[1])
    verify_plugin(Path(sys.argv[4]))
    print("File lists and bytes match the local build.")
