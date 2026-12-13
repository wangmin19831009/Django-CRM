#!/usr/bin/env bash
# Creates or updates the EPCRM Test Secrets without printing values.
#   crm-backend  SECRET_KEY, EDUPLUS_CREDENTIAL_KEY        (~/.config/bottlecrm/test-generated.env)
#                EDUPLUS_APP_ID, EDUPLUS_WEBHOOK_SECRET    (.secrets/webhook.secret)
#                DBPASSWORD, CELERY_BROKER_URL, CACHE_URL  (.secrets/resource.secret)
#   crm-storage  AWS_BUCKET_NAME, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_S3_REGION_NAME
#   crm-pg-ca    ca.crt, the managed PostgreSQL root certificate
# .secrets/ is the git-ignored directory of the main checkout; override with SECRETS_DIR.
set -euo pipefail
CFG=${CFG:-$HOME/.config/bottlecrm}
SECRETS_DIR=${SECRETS_DIR:-$(cd "$(git rev-parse --path-format=absolute --git-common-dir)/.." && pwd)/.secrets}
KUBECTL=${KUBECTL:-kubectl --kubeconfig $HOME/.kube/test-config --context default}
umask 077
# Plaintext copies live on the per-user tmpfs, never on disk, and only for this run.
tmp=$(mktemp -d -p "${XDG_RUNTIME_DIR:?XDG_RUNTIME_DIR must point at a private tmpfs}")
trap 'rm -rf "$tmp"' EXIT

val() {  # val FILE KEY SEP : the value of "KEY<SEP> value", failing if missing or empty
  local v
  v=$(tr -d '\r' <"$1" | sed -n "s/^$2$3[[:space:]]*//p" | tail -1 | sed 's/[[:space:]]*$//')
  [ -n "$v" ] || { echo "missing $2 in $1" >&2; return 1; }
  printf '%s' "$v"
}
res() { val "$SECRETS_DIR/resource.secret" "$1" =; }

apply_secret() {  # apply_secret NAME kubectl-create-args...
  # kubectl may echo the rejected object on failure, so its output is never shown.
  local name=$1; shift
  if $KUBECTL -n crm-test create secret generic "$name" "$@" \
    --dry-run=client -o yaml 2>/dev/null | $KUBECTL apply -f - >/dev/null 2>&1; then
    echo "secret/$name applied"
  else
    echo "secret/$name was not applied; check access to crm-test with kubectl auth can-i" >&2
    return 1
  fi
}

backend() {
  { echo "SECRET_KEY=$(val "$CFG/test-generated.env" SECRET_KEY =)"
    echo "EDUPLUS_CREDENTIAL_KEY=$(val "$CFG/test-generated.env" EDUPLUS_CREDENTIAL_KEY =)"
    echo "EDUPLUS_APP_ID=$(val "$SECRETS_DIR/webhook.secret" 'Numeric Application ID' :)"
    echo "EDUPLUS_WEBHOOK_SECRET=$(val "$SECRETS_DIR/webhook.secret" 'Webhook Secret' :)"
    echo "DBPASSWORD=$(res PGPASSWORD)"
    echo "CELERY_BROKER_URL=amqp://$(res RABBITMQ_USERNAME):$(res RABBITMQ_PASSWORD)@$(res RABBITMQ_HOST):$(res RABBITMQ_PORT)/$(res RABBITMQ_VHOST)"
    echo "CACHE_URL=redis://$(res REDIS_USERNAME):$(res REDIS_PASSWORD)@$(res REDIS_HOST):$(res REDIS_PORT)/$(res REDIS_DATABASE)"
  } >"$tmp/backend.env"
  apply_secret crm-backend --from-env-file="$tmp/backend.env"
}

storage() {
  { echo "AWS_BUCKET_NAME=$(res S3_BUCKET)"
    echo "AWS_ACCESS_KEY_ID=$(res S3_ACCESS_KEY)"
    echo "AWS_SECRET_ACCESS_KEY=$(res S3_SECRET_KEY)"
    echo "AWS_S3_REGION_NAME=$(res S3_REGION)"
  } >"$tmp/storage.env"
  apply_secret crm-storage --from-env-file="$tmp/storage.env"
}

pgca() {
  res PGSSLROOTCERT_BASE64 | base64 -d >"$tmp/ca.crt"
  grep -q 'BEGIN CERTIFICATE' "$tmp/ca.crt" || { echo "PGSSLROOTCERT_BASE64 is not a PEM certificate" >&2; return 1; }
  apply_secret crm-pg-ca --from-file=ca.crt="$tmp/ca.crt"
}

case "${1:-}" in
  backend|storage|pgca) "$1" ;;
  all) backend; storage; pgca ;;
  *) echo "usage: $0 backend|storage|pgca|all" >&2; exit 2 ;;
esac
