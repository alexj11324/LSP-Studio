#!/bin/bash
set -euo pipefail

output=${1:?Usage: bash scripts/icon.sh OUTPUT_DIR}
mkdir -p "$output"
xcrun actool apps/studio/AppIcon.icon --compile "$output" \
  --platform macosx --target-device mac --minimum-deployment-target 12.0 \
  --app-icon AppIcon --output-partial-info-plist "$output/AppIcon.plist"
test -s "$output/AppIcon.icns"
test -s "$output/Assets.car"
