#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SOURCE_DIR="$ROOT/frontend/node_modules/@xterm"
TARGET_DIR="$ROOT/android/app/src/main/assets/terminal/vendor"

if [ ! -d "$SOURCE_DIR" ]; then
  echo "缺少 frontend/node_modules/@xterm，请先在 frontend 目录执行 npm install" >&2
  exit 1
fi

mkdir -p "$TARGET_DIR"
cp "$SOURCE_DIR/xterm/lib/xterm.js" "$TARGET_DIR/xterm.js"
cp "$SOURCE_DIR/xterm/css/xterm.css" "$TARGET_DIR/xterm.css"
cp "$SOURCE_DIR/addon-fit/lib/addon-fit.js" "$TARGET_DIR/addon-fit.js"

echo "已同步终端本地资源到 $TARGET_DIR"
ls -lh "$TARGET_DIR"
