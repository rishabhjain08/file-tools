#!/usr/bin/env bash
# Pulls the latest BentoPDF and/or OmniTools into the CURRENT branch, then
# reports any OmniTools code we ported that changed upstream.
#
#   site/scripts/update-upstreams.sh            # both
#   site/scripts/update-upstreams.sh bentopdf
#   site/scripts/update-upstreams.sh omni-tools
#
# Run it on a new branch, never on main; then open a pull request. The audit
# runs on the pull request and must pass before anything is deployed.
# The "Update upstreams" GitHub workflow runs this same script for you.
set -euo pipefail
which="${1:-both}"
case "$which" in both|bentopdf|omni-tools) ;; *) echo "usage: $0 [both|bentopdf|omni-tools]"; exit 2;; esac
cd "$(git rev-parse --show-toplevel)"

if [[ "$(git rev-parse --abbrev-ref HEAD)" == "main" ]]; then
  echo "You are on main. Create a branch first: git switch -c update-upstreams"; exit 1
fi
if ! git diff --quiet || ! git diff --cached --quiet; then
  echo "Commit or stash your changes first."; exit 1
fi
ensure_remote() { git remote get-url "$1" >/dev/null 2>&1 || git remote add "$1" "$2"; }

if [[ "$which" != "omni-tools" ]]; then
  ensure_remote upstream-bentopdf https://github.com/alam00000/bentopdf.git
  git fetch --no-tags upstream-bentopdf main
  echo "== BentoPDF: merging $(git rev-parse --short upstream-bentopdf/main)"
  git merge --no-edit -m "Merge BentoPDF upstream $(git rev-parse --short upstream-bentopdf/main)" upstream-bentopdf/main
fi

if [[ "$which" != "bentopdf" ]]; then
  ensure_remote upstream-omni-tools https://github.com/iib0011/omni-tools.git
  git fetch --no-tags upstream-omni-tools main
  echo "== OmniTools: updating vendor/omni-tools to $(git rev-parse --short upstream-omni-tools/main)"
  git subtree pull --prefix vendor/omni-tools upstream-omni-tools main \
    -m "Update OmniTools reference to $(git rev-parse --short upstream-omni-tools/main)"
fi

echo "== Ported code check"
node site/scripts/check-ports.mjs || echo "(review the changes above; the site keeps using our current port meanwhile)"

cat <<'NEXT'

Next:
  1. Build and audit:  node site/scripts/build.mjs && (cd site && npm run scan && npm run audit)
  2. Update the upstream commits listed in PRIVACY-HARDENING.md.
  3. Push this branch and open a pull request into main.
NEXT
