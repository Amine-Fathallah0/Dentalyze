#!/usr/bin/env bash
# Smoke test for the docker compose stack. Start the stack first, then run this from anywhere:
#   docker compose up -d --build
#   bash scripts/smoke-test.sh
# Every check runs and prints PASS or FAIL; the script exits non-zero if any check failed.
# The API check registers a throwaway "smoke_<random>" dentist account in the stack's database.
set -uo pipefail

cd "$(dirname "$0")/.."

BACKEND_URL="${BACKEND_URL:-http://localhost:8000}"
FRONTEND_URL="${FRONTEND_URL:-http://localhost:5173}"
WAIT_SECONDS="${WAIT_SECONDS:-180}"

failures=0
pass() { echo "PASS  $1"; }
fail() { echo "FAIL  $1"; failures=$((failures + 1)); }

# Prints the HTTP status of a GET request, or 000 if nothing answered.
status_of() { curl -s -o /dev/null -w '%{http_code}' "$1"; }

# Retries a command every 3 seconds until it succeeds or WAIT_SECONDS have passed.
wait_for() {
  local deadline=$((SECONDS + WAIT_SECONDS))
  until "$@" >/dev/null 2>&1; do
    if [ "$SECONDS" -ge "$deadline" ]; then return 1; fi
    sleep 3
  done
}

backend_up() { [ "$(status_of "$BACKEND_URL/admin/login/")" = 200 ]; }
frontend_up() { [ "$(status_of "$FRONTEND_URL/")" = 200 ]; }
# `celery inspect ping` prints "pong" as soon as the worker replies, but keeps writing until its
# timeout ends. Piping it into `grep -q` would close the pipe early and fail the command with
# SIGPIPE, so the whole output is captured first and searched afterwards.
ping_output=""
worker_pong() {
  ping_output=$(docker compose exec -T worker celery -A mysite inspect ping --timeout 5 2>&1) &&
    grep -q pong <<< "$ping_output"
}

# The backend runs its migrations before Daphne starts, so it is the slowest service to answer.
echo "Waiting up to ${WAIT_SECONDS}s for the backend at $BACKEND_URL ..."
if ! wait_for backend_up; then
  fail "backend answers on $BACKEND_URL/admin/login/"
  echo "The backend never answered, so the other checks were skipped."
  exit 1
fi
pass "backend serves /admin/login/"

if docker compose exec -T backend python manage.py migrate --check >/dev/null; then
  pass "backend reaches Postgres and every migration is applied"
else
  fail "backend reaches Postgres and every migration is applied"
fi

code=$(status_of "$BACKEND_URL/static/admin/css/base.css")
if [ "$code" = 200 ]; then
  pass "collected static files are served"
else
  fail "collected static files are served (HTTP $code)"
fi

# Register a throwaway dentist, then log in with it through the API.
suffix="$(date +%s)$RANDOM"
user="smoke_$suffix"
password="Smoke-$suffix"
register_body=$(printf '{"username":"%s","email":"%s@example.com","password":"%s","full_name":"Smoke Test","location":"CI","contact_number":"%s"}' \
  "$user" "$user" "$password" "${suffix:0:15}")
code=$(curl -s -o /dev/null -w '%{http_code}' -H 'Content-Type: application/json' \
  -d "$register_body" "$BACKEND_URL/dentists/register/")
if [ "$code" = 201 ]; then
  pass "API registers a dentist"
else
  fail "API registers a dentist (HTTP $code)"
fi

login=$(curl -s -w '\n%{http_code}' -H 'Content-Type: application/json' \
  -d "{\"username\":\"$user\",\"password\":\"$password\"}" "$BACKEND_URL/login/")
code="${login##*$'\n'}"
if [ "$code" = 200 ] && printf '%s' "$login" | grep -q '"access"'; then
  pass "API logs the dentist in and returns an access token"
else
  fail "API logs the dentist in and returns an access token (HTTP $code)"
fi

# nginx serves the built app, and unknown paths fall back to index.html for React Router.
wait_for frontend_up
for path in / /login; do
  page=$(curl -s -w '\n%{http_code}' "$FRONTEND_URL$path")
  code="${page##*$'\n'}"
  if [ "$code" = 200 ] && printf '%s' "$page" | grep -q 'id="root"'; then
    pass "frontend serves $path"
  else
    fail "frontend serves $path (HTTP $code)"
  fi
done

if wait_for worker_pong; then
  pass "Celery worker answers a ping through Redis"
else
  fail "Celery worker answers a ping through Redis"
  echo "Last ping output:"
  echo "${ping_output:-<none>}"
fi

echo
if [ "$failures" -gt 0 ]; then
  echo "$failures check(s) failed."
  exit 1
fi
echo "All checks passed."
