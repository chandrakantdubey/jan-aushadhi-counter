#!/usr/bin/env bash
# Publishes deploy/pricelist to its own repository, so it is served from its own origin
# (https://bluerabbit1504.github.io/). Run `npm run build` first.
set -euo pipefail
repo="${1:-bluerabbit1504/bluerabbit1504.github.io}"
root="$(cd "$(dirname "$0")/.." && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
if ! gh repo view "$repo" >/dev/null 2>&1; then
  gh repo create "$repo" --public --description "Jan Aushadhi price list: the dated official MRP table and its agentic bridge"
fi
git clone --quiet "https://github.com/$repo.git" "$work/site"
find "$work/site" -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +
cp -R "$root/deploy/pricelist/." "$work/site/"
cd "$work/site"
git add -A
if git diff --cached --quiet; then echo "No change to publish."; exit 0; fi
git commit --quiet -m "Publish price list from jan-aushadhi-counter"
git push --quiet origin HEAD
gh api -X POST "repos/$repo/pages" -f "source[branch]=$(git branch --show-current)" -f "source[path]=/" >/dev/null 2>&1 || true
echo "Published $repo."
