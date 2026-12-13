#!/usr/bin/env bash
# Creates or updates the EPCRM Test Secrets without printing values.
#   crm-backend  SECRET_KEY, EDUPLUS_CREDENTIAL_KEY        (~/.config/bottlecrm/test-generated.env)
#                EDUPLUS_APP_ID, EDUPLUS_WEBHOOK_SECRET    (.secrets/webhook.secret)
#                DBPASSWORD, CELERY_BROKER_URL, CACHE_URL  (.secrets/resource.secret)
#   crm-storage  AWS_BUCKET_NAME, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_S3_REGION_NAME
#   crm-pg-ca    ca.crt, the managed PostgreSQL root certificate
# .secrets/ is the git-ignored directory of the main checkout; override with SECRETS_DIR.
set -euo pipefail
set +x  # tracing would print every value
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
enc() {  # enc VALUE : percent-encode one URL component; the value goes through stdin, not argv
  printf '%s' "$1" | python3 -c 'import sys, urllib.parse; print(urllib.parse.quote(sys.stdin.read(), safe=""), end="")'
}

apply_secret() {  # apply_secret NAME kubectl-create-args...
  # kubectl may echo the rejected object on failure, so its output is never shown.
  local name=$1; shift
  # Server-side apply: client-side apply would keep a copy of the data in an annotation.
  if $KUBECTL -n crm-test create secret generic "$name" "$@" \
    --dry-run=client -o yaml 2>/dev/null \
    | $KUBECTL apply --server-side --force-conflicts --field-manager=epcrm-secrets -f - >/dev/null 2>&1 \
    && $KUBECTL -n crm-test annotate secret "$name" kubectl.kubernetes.io/last-applied-configuration- >/dev/null 2>&1; then
    echo "secret/$name applied"
  else
    echo "secret/$name was not applied; check access to crm-test with kubectl auth can-i" >&2
    return 1
  fi
}

# One plain assignment per value: under set -e a missing one stops the script before any
# Secret is touched. A failed $(...) inside echo, or inside a longer string, would not.
backend() {
  local sk ck app hook pgpw mu mp mh mport mv ru rp rh rport rdb rmq rds
  sk=$(val "$CFG/test-generated.env" SECRET_KEY =)
  ck=$(val "$CFG/test-generated.env" EDUPLUS_CREDENTIAL_KEY =)
  app=$(val "$SECRETS_DIR/webhook.secret" 'Numeric Application ID' :)
  hook=$(val "$SECRETS_DIR/webhook.secret" 'Webhook Secret' :)
  pgpw=$(res PGPASSWORD)
  mu=$(res RABBITMQ_USERNAME); mp=$(res RABBITMQ_PASSWORD); mh=$(res RABBITMQ_HOST)
  mport=$(res RABBITMQ_PORT); mv=$(res RABBITMQ_VHOST)
  ru=$(res REDIS_USERNAME); rp=$(res REDIS_PASSWORD); rh=$(res REDIS_HOST)
  rport=$(res REDIS_PORT); rdb=$(res REDIS_DATABASE)
  mu=$(enc "$mu"); mp=$(enc "$mp"); mv=$(enc "$mv"); ru=$(enc "$ru"); rp=$(enc "$rp")
  rmq="amqp://$mu:$mp@$mh:$mport/$mv"
  rds="redis://$ru:$rp@$rh:$rport/$rdb"
  printf '%s\n' "SECRET_KEY=$sk" "EDUPLUS_CREDENTIAL_KEY=$ck" "EDUPLUS_APP_ID=$app" \
    "EDUPLUS_WEBHOOK_SECRET=$hook" "DBPASSWORD=$pgpw" "CELERY_BROKER_URL=$rmq" "CACHE_URL=$rds" >"$tmp/backend.env"
  apply_secret crm-backend --from-env-file="$tmp/backend.env"
}

storage() {
  local bucket key secret region
  bucket=$(res S3_BUCKET); key=$(res S3_ACCESS_KEY); secret=$(res S3_SECRET_KEY); region=$(res S3_REGION)
  printf '%s\n' "AWS_BUCKET_NAME=$bucket" "AWS_ACCESS_KEY_ID=$key" \
    "AWS_SECRET_ACCESS_KEY=$secret" "AWS_S3_REGION_NAME=$region" >"$tmp/storage.env"
  apply_secret crm-storage --from-env-file="$tmp/storage.env"
}

pgca() {
  local b64
  b64=$(res PGSSLROOTCERT_BASE64)
  printf '%s' "$b64" | base64 -d >"$tmp/ca.crt"
  grep -q 'BEGIN CERTIFICATE' "$tmp/ca.crt" || { echo "PGSSLROOTCERT_BASE64 is not a PEM certificate" >&2; return 1; }
  apply_secret crm-pg-ca --from-file=ca.crt="$tmp/ca.crt"
}

case "${1:-}" in
  backend|storage|pgca) "$1" ;;
  all) backend; storage; pgca ;;  # not &&: that would suspend set -e inside them
  *) echo "usage: $0 backend|storage|pgca|all" >&2; exit 2 ;;
esac
