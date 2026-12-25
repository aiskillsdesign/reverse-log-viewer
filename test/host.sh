#!/bin/sh
set -eu
profile=$(mktemp -d)
trap 'rm -rf "$profile"' EXIT
export REVERSE_TEST_RESULT="$profile/result"
code --wait --new-window --user-data-dir="$profile" --disable-extensions --disable-workspace-trust --extensionDevelopmentPath="$PWD" --extensionTestsPath="$PWD/test/host.js" || { cat "$REVERSE_TEST_RESULT"; exit 1; }
cat "$REVERSE_TEST_RESULT"
grep -q "host tests passed" "$REVERSE_TEST_RESULT"
