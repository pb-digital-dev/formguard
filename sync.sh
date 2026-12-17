#!/bin/bash
# Copy the canonical module into every app that vendors it. Run after editing src/*.js and bumping
# FORMGUARD_VERSION; then commit each app. check.sh proves every copy is identical to src/.
#   bash /c/Users/Mark/Repos/formguard/sync.sh
set -e
cd "$(dirname "$0")"
R=/c/Users/Mark/Repos
# "source|destination" pairs. ESM apps (afmvideos, ezcall) take the .cjs name so `import` works unchanged.
PAIRS=(
  "src/formguard.js|$R/dockquest/forms/lib/formguard.js"
  "src/inquiry-store.js|$R/dockquest/forms/lib/inquiry-store.js"
  "src/formguard.browser.js|$R/dockquest/dist/formguard.browser.js"
  "src/formguard.js|$R/wiprental/forms/lib/formguard.js"
  "src/inquiry-store.js|$R/wiprental/forms/lib/inquiry-store.js"
  "src/formguard.browser.js|$R/wiprental/dist/formguard.browser.js"
  "src/formguard.js|$R/fl-static/forms/lib/formguard.js"
  "src/inquiry-store.js|$R/fl-static/forms/lib/inquiry-store.js"
  "src/formguard.browser.js|$R/fl-static/dist/formguard.browser.js"
  "src/formguard.js|$R/sitecms/core/lib/formguard.js"
  "src/formguard.js|$R/afmmedia/lib/formguard.js"
  "src/inquiry-store.js|$R/afmmedia/lib/inquiry-store.js"
  "src/formguard.js|$R/afmvideos/src/lib/formguard.cjs"
  "src/inquiry-store.js|$R/afmvideos/src/lib/inquiry-store.cjs"
  "src/formguard.js|$R/eastcoastoffense/lib/formguard-core.js"
  "src/inquiry-store.js|$R/eastcoastoffense/lib/inquiry-store.js"
  "src/formguard.js|$R/ezcall/server/src/lib/formguard.cjs"
  "src/formguard.js|$R/goldentouchcraps/lib/formguard-core.js"
  "src/formguard.js|$R/pbdd/lib/formguard.js"
  "src/formguard.browser.js|$R/pbdd/public/js/formguard.browser.js"
)
for pair in "${PAIRS[@]}"; do
  src="${pair%%|*}"; dst="${pair##*|}"
  mkdir -p "$(dirname "$dst")"
  if [ -f "$dst" ] && cmp -s "$src" "$dst"; then echo "same    $dst"; else cp "$src" "$dst"; echo "updated $dst"; fi
done
