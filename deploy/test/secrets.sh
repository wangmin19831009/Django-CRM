#!/usr/bin/env bash
# Creates or updates the EPCRM Test Secrets from private env files without printing values.
#   crm-backend  SECRET_KEY, EDUPLUS_CREDENTIAL_KEY  (~/.config/bottlecrm/test-generated.env)
#                EDUPLUS_APP_ID, EDUPLUS_WEBHOOK_SECRET  (~/.config/bottlecrm/test-eduplus.env)
#   crm-storage  AWS_BUCKET_NAME, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, optional
#                AWS_S3_REGION_NAME  (~/.config/bottlecrm/test-minio.env)
# crm-postgres and crm-registry already exist and are not touched here.
set -euo pipefail
CFG=${CFG:-$HOME/.config/bottlecrm}
KUBECTL=${KUBECTL:-kubectl --kubeconfig $HOME/.kube/test-config --context default}
umask 077
# Plaintext copies live on the per-user tmpfs, never on disk, and only for this run.
tmp=$(mktemp -d -p "${XDG_RUNTIME_DIR:?XDG_RUNTIME_DIR must point at a private tmpfs}")
trap 'rm -rf "$tmp"' EXIT

pick() {  # pick FILE KEY... : copy only the named keys, failing on any that is missing or empty
  local file=$1; shift
  [ -r "$file" ] || { echo "missing $file" >&2; return 1; }
  for key in "$@"; do
    tr -d '\r' <"$file" | grep -E "^${key}=[^[:space:]]" | tail -1 \
      || { echo "missing ${key} in $file" >&2; return 1; }
  done
}

apply_secret() {  # apply_secret NAME ENVFILE
  # kubectl may echo the rejected object on failure, so its output is never shown.
  if $KUBECTL -n crm-test create secret generic "$1" --from-env-file="$2" \
    --dry-run=client -o yaml 2>/dev/null | $KUBECTL apply -f - >/dev/null 2>&1; then
    echo "secret/$1 applied ($(wc -l <"$2") keys)"
  else
    echo "secret/$1 was not applied; check access to crm-test with kubectl auth can-i" >&2
    return 1
  fi
}

case "${1:-}" in
  backend)
    { pick "$CFG/test-generated.env" SECRET_KEY EDUPLUS_CREDENTIAL_KEY
      pick "$CFG/test-eduplus.env" EDUPLUS_APP_ID EDUPLUS_WEBHOOK_SECRET; } >"$tmp/backend.env"
    apply_secret crm-backend "$tmp/backend.env" ;;
  storage)
    pick "$CFG/test-minio.env" AWS_BUCKET_NAME AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY >"$tmp/storage.env"
    tr -d '\r' <"$CFG/test-minio.env" | grep -E '^AWS_S3_REGION_NAME=[^[:space:]]' >>"$tmp/storage.env" || true
    apply_secret crm-storage "$tmp/storage.env" ;;
  *) echo "usage: $0 backend|storage" >&2; exit 2 ;;
esac
