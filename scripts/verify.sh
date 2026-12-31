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
  python3 scripts/verify-artifacts.py "$packer" "$dir"/itholds-cli-[0-9]*.tgz "$dir"/itholds-mcp-*.tgz "$work/itholds"
  npm install --global --prefix "$dir" --offline --ignore-scripts --no-audit --no-fund "$dir"/*.tgz
  node scripts/smoke.mjs "$dir" "$work/itholds"
  npm uninstall --global --prefix "$dir" --offline --ignore-scripts @itholds/cli @itholds/mcp
  for binary in itholds itholds-mcp; do
    test ! -e "$dir/bin/$binary"
    test ! -L "$dir/bin/$binary"
  done
  sha256sum "$dir"/*.tgz
done
sha256sum "$work/itholds"/*

output=${1:-"$work/releases"}
python3 scripts/stage.py "$work/npm" "$work/itholds" "$output"
for product in cli mcp obsidian; do
  (cd "$output/$product" && sha256sum --strict --check SHA256SUMS)
done
for product in cli mcp; do
  name=$(jq -r .name "packages/$product/package.json")
  version=$(jq -r .version "packages/$product/package.json")
  # npm refuses a dry run over a published version. Only the product being released must be new.
  if published=$(npm view "$name@$version" version 2>/dev/null) && test "$published" = "$version"; then
    if test "${PRODUCT:-}" = "$product"; then
      echo "$name@$version is already published" >&2
      exit 1
    fi
    echo "Skipping publish dry run for published $name@$version"
    continue
  fi
  (cd "$output/$product" && npm publish --dry-run --offline --ignore-scripts --access public ./*.tgz)
done
