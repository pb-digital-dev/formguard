#!/bin/bash
# Prove every vendored copy equals the canonical source (run before any deploy that touches a form).
cd "$(dirname "$0")"
bad=0
while IFS= read -r pair; do
  src="${pair%%|*}"; dst="${pair##*|}"; dst="${dst//\$R//c/Users/Mark/Repos}"
  if [ ! -f "$dst" ]; then echo "MISSING $dst"; bad=1; elif ! cmp -s "$src" "$dst"; then echo "DRIFT   $dst"; bad=1; fi
done < <(grep -oE '"src/[^|]+\|[^"]+"' sync.sh | tr -d '"')
[ $bad = 0 ] && echo "all vendored copies match src/ (v$(grep -oE "FORMGUARD_VERSION = '[^']+'" src/formguard.js | cut -d"'" -f2))"
exit $bad
