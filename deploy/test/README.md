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

`crm-postgres` (StatefulSet; roles `crm_owner` for migrations and `crm_app` at runtime, both
`NOSUPERUSER NOBYPASSRLS`), `crm-redis`, the `crm-migrate` Job, `crm-backend`
(`uvicorn crm.asgi:application`), `crm-worker`, `crm-beat`, `crm-frontend`.
`docker/backend/entrypoint.sh` is never used here: it creates a default administrator.

## Secrets

No secret value is in this directory. `secrets.sh` builds them from private files, mode 600:

| Secret | Keys | Source |
|---|---|---|
| `crm-postgres` | `POSTGRES_PASSWORD`, `CRM_OWNER_PASSWORD`, `CRM_APP_PASSWORD` | `test-generated.env` (created once with the database) |
| `crm-backend` | `SECRET_KEY`, `EDUPLUS_CREDENTIAL_KEY` | `test-generated.env` |
| | `EDUPLUS_APP_ID`, `EDUPLUS_WEBHOOK_SECRET` | `test-eduplus.env`, from the EduPlus2 developer portal |
| `crm-storage` | `AWS_BUCKET_NAME`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, optional `AWS_S3_REGION_NAME` | `test-minio.env`: a dedicated EPCRM key limited to its bucket on `minio.f123.pub` |

The backend refuses to start without all of `crm-backend` and `crm-storage` (`ENV_TYPE=prod`).

## Deploy

Images are built from a clean `git archive <sha>` and tagged `<utc-timestamp>-<short-sha>`;
the manifest takes them by digest.

```bash
K="kubectl --kubeconfig $HOME/.kube/test-config --context default -n crm-test"
sed -e "s#__BACKEND_IMAGE__#docker-hub.f123.pub/lfun/bottlecrm-backend@sha256:<digest>#" \
    -e "s#__FRONTEND_IMAGE__#docker-hub.f123.pub/lfun/bottlecrm-frontend@sha256:<digest>#" \
    epcrm-test.yaml > "$XDG_RUNTIME_DIR/epcrm-test.rendered.yaml"
./secrets.sh backend && ./secrets.sh storage
$K delete job crm-migrate --ignore-not-found        # a Job's pod template is immutable
$K apply -f "$XDG_RUNTIME_DIR/epcrm-test.rendered.yaml"
$K wait --for=condition=complete job/crm-migrate --timeout=600s
$K rollout restart deploy/crm-backend deploy/crm-worker deploy/crm-beat   # start on the migrated schema
```

`/mcp`, the webhook, the MCP metadata and `/healthz/` sit in their own Ingress. Traefik serves
them through its ingress-nginx provider, which ranks rules by length and ignores priority
annotations, so `/mcp` is a `Prefix` path: an `Exact` one loses to the web app's `PathPrefix(/)`.
`crm-data-stores` admits only the Django, Celery and migration pods to Redis and Postgres.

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
