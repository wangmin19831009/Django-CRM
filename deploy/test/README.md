# EPCRM Test deployment

Cluster `test` (`~/.kube/test-config`, context `default`), namespace `crm-test`, Traefik ingress,
wildcard DNS and certificate for `*.f123.pub`. Nothing here is for production.

| Host | Serves |
|---|---|
| `https://epcrm-test.f123.pub` | Web app, plus `/api/eduplus/webhook/`, `/mcp`, `/.well-known/oauth-protected-resource*` and `/healthz/` on Django |
| `https://epcrm-api-test.f123.pub` | Django only, for links the API builds from `DOMAIN_NAME` |

The web app owns every other `/api/*` path on the main host (its server-side proxies), which is
why Django needs a host of its own.

## Workloads

The `crm-migrate` Job, `crm-backend` (`uvicorn crm.asgi:application`), `crm-worker`, `crm-beat`
and `crm-frontend`. `docker/backend/entrypoint.sh` is never used here: it creates a default
administrator.

Backing services are the managed Test ones, not pods in this namespace:

| Service | Use | Notes |
|---|---|---|
| PostgreSQL `pgsql` (database `epcrm`) | Django, migrations | TLS `verify-full` against `crm-pg-ca`; role `epcrm_test_owner` is `NOSUPERUSER NOBYPASSRLS`, and tables use `FORCE ROW LEVEL SECURITY`, so RLS binds its queries although it owns them. As owner it could still drop or alter policies, so this single role is acceptable for synthetic Test data only: production needs a separate non-owner runtime role |
| RabbitMQ vhost `epcrm` | Celery broker | No result backend: nothing reads task results. Plain AMQP, on the trusted private network only |
| Redis (shared DB 0) | Django cache, DRF throttle counters | The ACL admits only keys under `epcrm:test:` (`CACHE_KEY_PREFIX`). Plain Redis protocol, on the trusted private network only |
| MinIO `minio.f123.pub`, bucket `epcrm` | Uploaded files | Private bucket; policy `epcrm-objects-rw` |

## Secrets

No secret value is in this directory. `secrets.sh all` builds them, printing no values, from the
git-ignored `.secrets/` of the main checkout and `~/.config/bottlecrm/test-generated.env` (mode 600):

| Secret | Keys | Source |
|---|---|---|
| `crm-backend` | `SECRET_KEY`, `EDUPLUS_CREDENTIAL_KEY` | `test-generated.env` |
| | `EDUPLUS_APP_ID`, `EDUPLUS_WEBHOOK_SECRET` | `.secrets/webhook.secret`, from the EduPlus2 registration |
| | `DBPASSWORD`, `CELERY_BROKER_URL`, `CACHE_URL` | `.secrets/resource.secret` |
| `crm-storage` | `AWS_BUCKET_NAME`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_S3_REGION_NAME` | `.secrets/resource.secret` |
| `crm-pg-ca` | `ca.crt` | `.secrets/resource.secret` |

The backend refuses to start without `crm-backend` and `crm-storage` (`ENV_TYPE=prod`).

## Deploy

Images are built from a clean `git archive <sha>` and tagged `<utc-timestamp>-<short-sha>`;
the manifest takes them by digest.

```bash
K="kubectl --kubeconfig $HOME/.kube/test-config --context default -n crm-test"
sed -e "s#__BACKEND_IMAGE__#docker-hub.f123.pub/lfun/bottlecrm-backend@sha256:<digest>#" \
    -e "s#__FRONTEND_IMAGE__#docker-hub.f123.pub/lfun/bottlecrm-frontend@sha256:<digest>#" \
    epcrm-test.yaml > "$XDG_RUNTIME_DIR/epcrm-test.rendered.yaml"
./secrets.sh all
$K delete job crm-migrate --ignore-not-found        # a Job's pod template is immutable
# Migrate first: applying everything at once would roll the Deployments onto the new image
# before the schema exists, and /healthz/ is static, so it would not hold traffic back.
$K apply -l epcrm.f123.pub/phase=migrate -f "$XDG_RUNTIME_DIR/epcrm-test.rendered.yaml"
$K wait --for=condition=complete job/crm-migrate --timeout=600s
$K apply -f "$XDG_RUNTIME_DIR/epcrm-test.rendered.yaml"
$K rollout restart deploy/crm-backend deploy/crm-worker deploy/crm-beat   # pick up changed Secrets
```

`/mcp`, the webhook, the MCP metadata and `/healthz/` sit in their own Ingress. Traefik serves
them through its ingress-nginx provider, which ranks rules by length and ignores priority
annotations, so `/mcp` is a `Prefix` path: an `Exact` one loses to the web app's `PathPrefix(/)`.

## EduPlus2 registration

| Field | Value |
|---|---|
| Application name / code | EPCRM / `epcrm` |
| Homepage | `https://epcrm-test.f123.pub` |
| OAuth callback | `https://epcrm-test.f123.pub/login/eduplus/callback` |
| Workbench entry | `https://epcrm-test.f123.pub/login/{tenant_code}` |
| Webhook | `https://epcrm-test.f123.pub/api/eduplus/webhook/` |
| Issuer | `https://eduplus-auth-test.f123.pub/realms/eduplus` |
| Scopes | `openid profile email` |
| MCP resource | `https://epcrm-test.f123.pub/mcp` |

## Email

No approved Test SMTP relay exists, so `EMAIL_BACKEND` is the console backend and mail lands in
the pod log. EduPlus mode turns native sign-in off, so no message carries a sign-in link, and Test
tenants hold synthetic data only. Customer-portal sign-in codes and portal links still go
through email and would appear in the worker log, so the customer portal is not used on Test
until an SMTP relay is approved; then point `EMAIL_BACKEND` at SMTP.

## Production requirements (not met on Test)

Test runs with exceptions the product owner accepted for synthetic data only. A production
deployment must not go live until each of these holds:

1. **Two database roles.** A migration owner that owns the schema and business tables, and a
   separate application runtime role that the backend, worker and beat use. The runtime role has
   no `SUPERUSER`, no `BYPASSRLS`, owns no business table, and holds no privilege that can create,
   alter or drop an RLS policy or disable row security (only `SELECT`, `INSERT`, `UPDATE`,
   `DELETE` on tables and `USAGE` on sequences). Test uses the single owner role
   `epcrm_test_owner` because the managed database grants no other.
2. **Encrypted transport to Redis and RabbitMQ** (`rediss://`, `amqps://`, verified certificates),
   plus network access rules that admit only EPCRM's own workloads. Test uses plain connections on
   the trusted private network.
3. **Client IP for rate limits.** The organization-code lookup limit is per client address. On
   Test every visitor shares one bucket because the proxies do not pass the address through.
   Production needs the relay secret (`RELAY_SECRET`) between the web app and the API, and a
   trusted proxy path that sets the visitor address. Forwarded headers from untrusted hops are
   never believed.
