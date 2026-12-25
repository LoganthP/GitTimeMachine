#!/bin/sh
# Runs the end-to-end tests against the real container, read-only first, then writable, then after a restart.
# Usage: e2e/run.sh        (needs Docker, git, python3 and Node)
set -eu
cd "$(dirname "$0")"; root=$(cd .. && pwd)
[ -d node_modules ] || npm ci
[ -n "${PLAYWRIGHT_BROWSERS_PATH:-}" ] || npx playwright install chromium 2>/dev/null || true
sh ./fixtures.sh
export GTM_REPOS_DIR="$PWD/work/repos" GTM_RECOVERED_DIR="$PWD/work/recovered" GTM_PORT="${GTM_PORT:-18084}" GTM_RATE_LIMIT_PER_10S=5000
export GTM_FIXTURES=1 GTM_URL="http://localhost:$GTM_PORT"
dc="docker compose -p gtm-e2e -f $root/docker-compose.yml"
trap '$dc down -v >/dev/null 2>&1' EXIT
up() { $dc up -d --wait ${GTM_E2E_BUILD:-"--build"}; }
echo "== read-only mount"; up; npx playwright test
cp test-results/results.json /tmp/gtm-ro.json 2>/dev/null || true
echo "== writable mount"; export GTM_REPOS_MODE=rw GTM_ALLOW_WORKTREE_RESTORE=true GTM_EXPECT_RW=1; up; npx playwright test
echo "== restart keeps data"
before=$(curl -s "$GTM_URL/api/repos" | tr '{' '\n' | grep -c '"id"'); logs=$(curl -s "$GTM_URL/api/recovery/log" | tr '{' '\n' | grep -c '"id"')
notes() { for i in $(curl -s "$GTM_URL/api/repos" | grep -o '"id":"[0-9a-f]*"' | cut -d'"' -f4); do curl -s "$GTM_URL/api/repos/$i/capsules"; curl -s "$GTM_URL/api/repos/$i/saved"; done | grep -o '"id"' | wc -l; }
kept=$(notes)
$dc restart >/dev/null; sleep 3
[ "$before" = "$(curl -s "$GTM_URL/api/repos" | tr '{' '\n' | grep -c '"id"')" ] && [ "$logs" = "$(curl -s "$GTM_URL/api/recovery/log" | tr '{' '\n' | grep -c '"id"')" ] && [ "$kept" = "$(notes)" ] && [ "$kept" -gt 0 ] && echo "ok: $before repositories, $logs recovery entries and $kept notes survived"
echo "== container"
$dc exec -T app sh -c 'for p in /proc/[0-9]*; do [ "$(cat $p/comm 2>/dev/null)" = gittimemachine ] && echo "server runs as user $(awk "/^Uid/{print \$2}" $p/status), capabilities $(awk "/^CapEff/{print \$2}" $p/status)"; done; touch /usr/x 2>&1 | head -1'
echo "== clean shutdown"; $dc logs app --no-log-prefix | grep -q "shutting down" && echo ok || { echo "the server was killed instead of stopping"; exit 1; }
echo "== errors in the log"; $dc logs app --no-log-prefix | grep -E '"level":"ERROR"|panicked' && exit 1 || echo none
