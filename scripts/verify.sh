#!/usr/bin/env bash
set -euo pipefail
umask 022
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
bun run build
mkdir "$work"/{npm,bun,itholds}
cp packages/obsidian/{manifest.json,main.js,styles.css,LICENSE,THIRD-PARTY-NOTICES.txt} "$work/itholds/"
for package in cli mcp; do
  (
    cd "packages/$package"
    npm pack --offline --pack-destination "$work/npm"
    bun pm pack --destination "$work/bun"
  )
done
for packer in npm bun; do
  dir="$work/$packer"
  python3 scripts/verify-artifacts.py "$packer" "$dir"/itholds-[0-9]*.tgz "$dir"/itholds-mcp-*.tgz "$work/itholds"
  npm install --global --prefix "$dir" --offline --ignore-scripts --no-audit --no-fund "$dir"/*.tgz
  "$dir/bin/itholds" --version
  "$dir/bin/itholds" check sample-vault --json > "$dir/report.json"
  npm uninstall --global --prefix "$dir" --offline --ignore-scripts itholds itholds-mcp
  sha256sum "$dir"/*.tgz
done
sha256sum "$work/itholds"/*
