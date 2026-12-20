#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

step() {
  echo
  echo "==> $1"
}

step "typecheck"
npm run typecheck

step "test"
npm test
if compgen -G "scripts/*.test.mjs" > /dev/null; then
  node --test scripts/*.test.mjs
fi

step "build"
npm run build

if [ -f scripts/check-structure.mjs ]; then
  step "structure check"
  node scripts/check-structure.mjs
fi

step "runtime smoke (dist + real HTTP)"
node scripts/smoke-runtime.mjs

step "web smoke (built site + headless Chrome)"
node scripts/smoke-web.mjs

echo
echo "VERIFY PASSED"
