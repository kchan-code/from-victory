#!/usr/bin/env bash
# =============================================================================
# FV-790 — claim_ops_alert() under REAL concurrent sessions.
#   1. 30 sessions claim ONE key at once          -> exactly one 'send'.
#   2. 30 sessions claim 30 DISTINCT keys, cap 5  -> exactly five 'send'.
# Uses throwaway rows only (key prefix fv790c-, today's UTC daily row, which
# the ops limiter tables never hold in a fresh local database); cleaned on exit.
#
# Usage: 02_ops_alert_claim_race.sh DB_URL   (called by ../run.sh)
# =============================================================================
set -euo pipefail

DB_URL="$1"
PSQL=(psql "$DB_URL" -v ON_ERROR_STOP=1 --no-psqlrc --quiet -tA)
WORK="$(mktemp -d)"

CLEAR="delete from public.ops_alert_dedup where alert_key like 'fv790c-%'; delete from public.ops_alert_daily where day = (now() at time zone 'utc')::date;"

cleanup() {
  "${PSQL[@]}" -c "$CLEAR" >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap cleanup EXIT

# run_batch <name> <n> <same|distinct> <cap>  -> prints the number of 'send' results
run_batch() {
  local name="$1" n="$2" mode="$3" cap="$4" i key
  for i in $(seq 1 "$n"); do
    key="fv790c-$name"
    if [ "$mode" = distinct ]; then key="fv790c-$name-$i"; fi
    "${PSQL[@]}" -c "select public.claim_ops_alert('$key', 3600, $cap)" > "$WORK/$name.$i" &
  done
  wait
  cat "$WORK/$name".* | grep -c '^send$' || true
}

"${PSQL[@]}" -c "$CLEAR" >/dev/null

SENDS="$(run_batch same 30 same 1000)"
if [ "$SENDS" != "1" ]; then
  echo "FV-790 FAIL: 30 concurrent claims of one key produced $SENDS sends (expected 1)"
  exit 1
fi

"${PSQL[@]}" -c "$CLEAR" >/dev/null

SENDS="$(run_batch cap 30 distinct 5)"
if [ "$SENDS" != "5" ]; then
  echo "FV-790 FAIL: 30 concurrent distinct claims with cap 5 produced $SENDS sends (expected 5)"
  exit 1
fi

echo "  [PASS] 02_ops_alert_claim_race (FV-790): one send per key, sends never exceed the cap"
