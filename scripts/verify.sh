#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

step() {
  echo
  echo "==> $1"
}

step "session isolation guard"
node scripts/session-guard.mjs

step "typecheck"
npm run typecheck

step "test"
npm test
if compgen -G "scripts/*.test.mjs" > /dev/null; then
  node --test "scripts/*.test.mjs"
fi

step "build"
npm run build

step "preflight (dev mode)"
node scripts/preflight.mjs --mode=dev

if [ -n "${VIET_DB_PATH:-}" ] || [ -f apps/api/data/app.db ]; then
  step "database check (read-only + schema)"
  node scripts/check-db.mjs
fi

if [ -f scripts/check-structure.mjs ]; then
  step "structure check"
  node scripts/check-structure.mjs
fi

if [ -f scripts/check-db-schema.mjs ]; then
  step "db schema types check"
  node scripts/check-db-schema.mjs
fi

if [ -f scripts/feature-map-coverage.mjs ]; then
  step "feature map coverage"
  node scripts/feature-map-coverage.mjs
fi

step "runtime smoke (dist + real HTTP)"
node scripts/smoke-runtime.mjs

step "web smoke (built site + headless Chrome)"
node scripts/smoke-web.mjs

step "admin smoke (real login + editor + mobile navigation)"
node scripts/smoke-admin.mjs

if [ -f scripts/smoke-pages.mjs ]; then
  step "page smoke (interactive pages + headless Chrome)"
  node scripts/smoke-pages.mjs
fi

if [ -f scripts/smoke-mobile-web.mjs ]; then
  step "mobile web smoke (expo export + headless Chrome)"
  node scripts/smoke-mobile-web.mjs
fi

echo
echo "VERIFY PASSED"
