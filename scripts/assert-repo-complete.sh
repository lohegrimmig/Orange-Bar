#!/usr/bin/env bash
# Vor npm test auf dem Server: prüft, ob der Checkout vollständig ist (nicht nur public/* gepatcht).
set -euo pipefail
cd "$(dirname "$0")/.."

fail() { echo "assert-repo-complete: $*" >&2; exit 1; }

test -f server/facilitator.js || fail "server/facilitator.js fehlt – git pull origin main"
test -f server/wallet.js || fail "server/wallet.js fehlt"
test -f server/proof.js || fail "server/proof.js fehlt – git pull origin main"
test -f server/pay-binding.js || fail "server/pay-binding.js fehlt – git pull origin main"

for sym in initSelfCustodyWallet payRequestStatusFromChain collectionHintFromObject displayFromObject; do
  grep -Eq "export (async )?function ${sym}\b" server/wallet.js \
    || fail "${sym} nicht in server/wallet.js – veralteter Server-Stand, bitte git pull"
done

echo "assert-repo-complete: OK ($(git rev-parse --short HEAD 2>/dev/null || echo 'no-git'))"