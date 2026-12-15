#!/usr/bin/env sh
# Trigger a Dokploy redeploy via its deploy webhook.
#   DOKPLOY_WEBHOOK_URL=https://dokploy.example.com/api/deploy/<token> sh scripts/dokploy-deploy.sh
# (compose services use .../api/deploy/compose/<token>)
#
# Dokploy answers 200 {"message":"... deployed successfully"} when the job is queued.
# 301/400/404 are *permanent* answers (branch/image mismatch, Auto Deploy off, wrong token)
# and are not retried. The URL contains a secret token, so it is never printed.
set -eu

if [ -z "${DOKPLOY_WEBHOOK_URL:-}" ]; then
  echo "DOKPLOY_WEBHOOK_URL is not set - skipping redeploy."
  exit 0
fi

body=$(mktemp)
trap 'rm -f "$body"' EXIT

for attempt in 1 2 3 4; do
  code=$(curl -sS -m 30 -o "$body" -w '%{http_code}' -X POST \
    -H 'Content-Type: application/json' -d '{}' "$DOKPLOY_WEBHOOK_URL" || true)
  [ -n "$code" ] || code=000

  if [ "$code" = 200 ] && grep -q 'deployed successfully' "$body"; then
    echo "Dokploy: $(cat "$body")"
    exit 0
  fi

  echo "Attempt $attempt: HTTP $code $(head -c 300 "$body")"
  case "$code" in
    301|400|404) echo "Permanent error from Dokploy - check Auto Deploy is ON and the webhook URL/token."; exit 1 ;;
  esac
  [ "$attempt" -lt 4 ] && sleep $((attempt * 5))
done
echo "Dokploy webhook failed after 4 attempts."
exit 1
