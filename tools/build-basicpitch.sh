#!/bin/sh
# Rebuild assets/basicpitch/ (Basic Pitch with TensorFlow.js as one script, plus its model).
set -e
D=$(mktemp -d); cp "$(dirname "$0")/basicpitch-entry.js" "$D/entry.js"; cd "$D"
npm init -y >/dev/null && npm install --silent @spotify/basic-pitch@1.0.1 esbuild
npx esbuild entry.js --bundle --minify --format=iife --outfile=bp.bundle.js
OUT="$(cd - >/dev/null; cd "$(dirname "$0")/.." && pwd)/assets/basicpitch"
cp bp.bundle.js node_modules/@spotify/basic-pitch/model/model.json node_modules/@spotify/basic-pitch/model/group1-shard1of1.bin node_modules/@spotify/basic-pitch/LICENSE "$OUT/"
echo "wrote $OUT"
