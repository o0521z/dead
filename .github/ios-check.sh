# Keep widget dumps, endpoints and application diagnostics out of public logs.
set -eu
log=$(mktemp)
trap 'rm -f "$log"' EXIT
status=0
"$@" >"$log" 2>&1 || status=$?
grep -Eo 'DOCKDESK_(MOCK_DESKTOP|SCOUT_SEARCH|SCOUT_LIBRARY)|All tests passed!|Some tests failed\.|[[:alnum:]_/]+\.dart:[0-9]+:[0-9]+: Error:|A RenderFlex overflowed|MissingPluginException|TestFailure|TimeoutException|Error launching application' "$log" | sort -u || true
exit "$status"
