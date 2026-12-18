#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ANDROID_DIR="$ROOT/android"

export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
export ANDROID_SDK_ROOT="${ANDROID_SDK_ROOT:-$ANDROID_HOME}"

# Gradle 8.14 与 AGP 8.2 需要 JDK 17；优先使用环境中的 JDK 17。
if [ -z "${JAVA_HOME:-}" ] || ! "$JAVA_HOME/bin/java" -version 2>&1 | grep -q '"17\.'; then
  JDK17_BIN="$(find "$HOME/.version-fox/cache/java" -maxdepth 4 -path '*/bin/java' -type f 2>/dev/null | grep -E '17\.' | head -1 || true)"
  if [ -n "$JDK17_BIN" ]; then
    export JAVA_HOME="$(cd "$(dirname "$JDK17_BIN")/.." && pwd)"
    export PATH="$JAVA_HOME/bin:$PATH"
  fi
fi

GRADLE_BIN="${GRADLE_BIN:-}"
if [ -z "$GRADLE_BIN" ]; then
  GRADLE_BIN="$(find "$HOME/.gradle/wrapper/dists" -path '*/gradle-*/bin/gradle' -type f 2>/dev/null | head -1 || true)"
fi
if [ -z "$GRADLE_BIN" ]; then
  GRADLE_BIN="$(command -v gradle || true)"
fi
if [ -z "$GRADLE_BIN" ]; then
  echo "未找到可用的 Gradle，请设置 GRADLE_BIN 或安装 Gradle 8.2 以上版本" >&2
  exit 1
fi

cd "$ANDROID_DIR"
"$GRADLE_BIN" --offline "$@" :app:assembleDebug

APK="$ANDROID_DIR/app/build/outputs/apk/debug/app-debug.apk"
if [ ! -f "$APK" ]; then
  echo "未生成 APK: $APK" >&2
  exit 1
fi
echo "APK: $APK"
