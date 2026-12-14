#!/usr/bin/env bash
set -euo pipefail

# Existing 1.0.x candidates retain their original versions. Build 104
# starts the Windows 2.0 line without resetting GitHub's run counter.
build=${1:-}
[[ "$build" =~ ^[1-9][0-9]{0,8}$ ]] || { echo 'Invalid Windows build number' >&2; exit 1; }
if (( build >= 104 )); then
  printf '2.0.%s\n' "$((build - 104))"
else
  printf '1.0.%s\n' "$build"
fi
