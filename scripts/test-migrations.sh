#!/usr/bin/env bash
# Applies every migration to a throwaway local PostgreSQL and runs the SQL
# assertion suites in supabase/tests. Needs PostgreSQL 15+ binaries on PATH
# (initdb, pg_ctl, psql). Never points at a remote database.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DIR="$(mktemp -d)"
PORT="${PGTEST_PORT:-55439}"
cleanup() { pg_ctl -D "$DIR/data" stop -m fast >/dev/null 2>&1 || true; rm -rf "$DIR"; }
trap cleanup EXIT
initdb -D "$DIR/data" -U postgres --auth=trust >/dev/null
pg_ctl -D "$DIR/data" -o "-p $PORT -k $DIR -c listen_addresses=''" -l "$DIR/log" start >/dev/null
sleep 1
PSQL=(psql -h "$DIR" -p "$PORT" -U postgres -v ON_ERROR_STOP=1 -q)
# Supabase's API roles; service_role bypasses RLS there too.
"${PSQL[@]}" -c "create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;"
for file in "$ROOT"/supabase/migrations/*.sql; do
  "${PSQL[@]}" -f "$file" >/dev/null
  echo "applied $(basename "$file")"
done
# The newest migrations must be safe to run twice (the SQL Editor makes repeats easy).
for file in "$ROOT"/supabase/migrations/2026122*.sql; do
  "${PSQL[@]}" -f "$file" >/dev/null 2>&1
  echo "re-applied $(basename "$file")"
done
for file in "$ROOT"/supabase/tests/*.test.sql; do
  "${PSQL[@]}" -f "$file" 2>&1 | sed -n "s/^psql:.*NOTICE:  //p; /ERROR/p; /assert/p"
  echo "passed $(basename "$file")"
done
PGHOST="$DIR" PGPORT="$PORT" "$ROOT/supabase/tests/concurrency.sh"
echo "passed concurrency.sh"
