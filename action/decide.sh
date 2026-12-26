#!/usr/bin/env bash
# Is this build new to the workflow? MATCHED is the cache key that was restored: this build's own key, another
# build's (same prefix), or empty on the first run. Writes `changed` and `remember` (save this build's key).
set -euo pipefail

changed=false
remember=false

if [ -n "$BUILD" ] && [ "$MATCHED" != "$PREFIX$BUILD" ]; then
  remember=true
  mkdir -p "$SEEN_DIR"
  printf '%s\n' "$BUILD" > "$SEEN_DIR/build"
  if [ -n "$MATCHED" ] || [ "$RUN_ON_FIRST" = "true" ]; then
    changed=true
    cat "$RUNNER_TEMP/silentship-summary.md" >> "$GITHUB_STEP_SUMMARY"
    echo "New Office.js build: $BUILD"
  else
    echo "First run: remembering $BUILD. The next build will be reported."
  fi
elif [ -n "$BUILD" ]; then
  echo "Nothing new: $BUILD was already reported."
fi

{
  echo "changed=$changed"
  echo "remember=$remember"
} >> "$GITHUB_OUTPUT"
