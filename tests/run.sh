#!/bin/bash
# Runs every test: unit tests in several time zones, and the browser tests in parallel parts.
cd "$(dirname "$0")/.."; export NODE_PATH=${NODE_PATH:-$(npm root -g)}; N=${N:-4}; T=$(mktemp -d)
node build.mjs
for z in America/Jamaica Asia/Tokyo America/Los_Angeles; do TZ=$z node --test --test-reporter=spec tests/engine.test.js > "$T/engine-${z//\//-}" 2>&1 & done
TZ=America/Jamaica node --test --test-reporter=spec tests/api.test.js > "$T/api" 2>&1 &
TZ=America/Jamaica node --test --test-reporter=spec tests/widget.test.js > "$T/widget" 2>&1 &
for i in $(seq $N); do SHARD=$i/$N TZ=America/Jamaica node --test --test-reporter=spec tests/app.test.js > "$T/app-$i" 2>&1 & done
wait
for f in "$T"/*; do echo "$(basename $f): $(grep -E '^ℹ (pass|fail|skipped)' $f | tr '\n' ' ')"; done
sed -n '/failing tests/,$p' "$T"/* | grep -vE '^\s+at ' | cut -c1-400 | head -${LINES_MAX:-90}
