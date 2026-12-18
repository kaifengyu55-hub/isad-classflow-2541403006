#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
root="$PWD"
src="$root/05-实施成果"
mkdir -p dist/portable
cd dist/portable
while read -r digest path; do
  if [[ ! -f "$path" ]]; then
    mkdir -p "$(dirname "$path")"
    curl -fsSL --retry 2 "https://nodejs.org/dist/v24.24.0/$path" -o "$path"
  fi
  printf '%s  %s\n' "$digest" "$path" | sha256sum -c -
done < "$root/node-runtime.sha256"
for variant in win-x64 win-arm64 linux-x64 linux-arm64 darwin-arm64 darwin-x64; do
  dir="ClassFlow-$variant"
  stage=$(mktemp -d)
  dest="$stage/$dir"
  mkdir -p "$dest/runtime"
  cp "$src"/{classroom.cjs,README.md,THIRD-PARTY.txt} "$dest/"
  if [[ $variant == win-* ]]; then
    cp "$variant/node.exe" "$dest/runtime/"
    cp "$src/Start.cmd" "$dest/"
    tar xOzf node-v24.24.0-linux-x64.tar.gz node-v24.24.0-linux-x64/LICENSE > "$dest/runtime/LICENSE"
  else
    name="node-v24.24.0-$variant"
    tar xOzf "$name.tar.gz" "$name/bin/node" > "$dest/runtime/node"
    tar xOzf "$name.tar.gz" "$name/LICENSE" > "$dest/runtime/LICENSE"
    cp "$src/Start.command" "$dest/"
    chmod 755 "$dest/Start.command" "$dest/runtime/node"
  fi
  (cd "$stage" && zip -q -1 -r "$dir.zip" "$dir")
  mv "$stage/$dir.zip" .
done
sha256sum ClassFlow-*.zip > SHA256SUMS.txt
