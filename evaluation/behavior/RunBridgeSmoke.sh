#!/bin/sh
# Launch only the independently verified no-provider lab; never reuse a Dot token or existing db.
set -eu
WP_SRC="$(realpath "$1")"
OUT="$(realpath "$2")"
BIN="$WP_SRC/src-tauri/target/debug/ohmyworkpanel-server"
PIN="$3"
case "$PIN" in *[!0-9a-f]*) echo "Expected lowercase SHA-256" >&2; exit 2;; esac
[ "${#PIN}" -eq 64 ] || exit 2
[ "$(sha256sum "$BIN" | cut -d ' ' -f 1)" = "$PIN" ] || { echo 'Unverified WorkPanel binary' >&2; exit 2; }
[ ! -e "$OUT/case-plan.json" ] && [ ! -e "$OUT/case-receipt.json" ] || exit 2
PORT=17464
umask 077
LAB="$(mktemp -d)"
mkdir "$LAB/home" "$LAB/cases"
openssl rand -hex 32 > "$LAB/owner"
openssl rand -hex 32 > "$LAB/dot"
env -i PATH=/usr/bin:/bin HOME="$LAB/home" OHMYWORKPANEL_WIKI_RETRIEVE=0 \
  OHMYWORKPANEL_ADMIN_PASSWORD_FILE="$LAB/owner" OHMYWORKPANEL_BOT_LAB_TOKEN_FILE="$LAB/dot" \
  OHMYWORKPANEL_DATA_DIR="$LAB/data" OHMYWORKPANEL_WEB_DIST="$WP_SRC/dist" \
  OHMYWORKPANEL_EVAL_DIR="$LAB/cases" OHMYWORKPANEL_PORT="$PORT" "$BIN" > "$LAB/service.log" 2>&1 &
PID=$!
cleanup() {
  kill "$PID" 2>/dev/null || true
  wait "$PID" 2>/dev/null || true
  # This directory is newly created by mktemp above and contains ephemeral lab
  # credentials and generated SQLite data. Do not copy any of it into the report.
  rm -rf "$LAB"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
i=0
until curl --noproxy '*' -fsS --max-time 1 "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1; do
  kill -0 "$PID"
  i=$((i+1))
  [ "$i" -lt 100 ] || { echo 'Lab did not become ready' >&2; exit 1; }
  sleep .05
done
kill -0 "$PID"
NODE_USE_ENV_PROXY=0 node evaluation/behavior/CaseSmoke.mjs "$PORT" "$LAB/dot" "$LAB/owner" "$LAB/cases" "$OUT"
