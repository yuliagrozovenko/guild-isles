#!/usr/bin/env bash
# Десять независимых запусков полного локального набора на одном чистом коммите.
set -euo pipefail
cd "$(dirname "$0")/.."
commit=$(git rev-parse HEAD)
tree=$(git rev-parse HEAD^{tree})
mkdir -p dist/android
log=$(mktemp -d "dist/android/checks-XXXXXXXX")
echo "$log"
export NO_COLOR=1
for n in {01..10}; do
  test "$(git rev-parse HEAD)" = "$commit"
  test -z "$(git status --porcelain)"
  echo "BEGIN $n $commit $tree $(date -u +%FT%TZ)" | tee "$log/$n.log"
  npm run rustore:verify >> "$log/$n.log" 2>&1 || { tail -n 40 "$log/$n.log"; exit 1; }
  test "$(git rev-parse HEAD)" = "$commit"
  test -z "$(git status --porcelain)"
  echo "PASS $n $commit $tree $(date -u +%FT%TZ)" | tee -a "$log/$n.log"
  sha256sum "$log/$n.log" >> "$log/SHA256SUMS.txt"
done
sha256sum -c "$log/SHA256SUMS.txt"
