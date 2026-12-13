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

```bash
TAG=<utc-timestamp>-<short-sha>          # images built from `git archive <sha>`
sed -e "s#__BACKEND_IMAGE__#docker-hub.f123.pub/lfun/bottlecrm-backend@sha256:...#" \
    -e "s#__FRONTEND_IMAGE__#docker-hub.f123.pub/lfun/bottlecrm-frontend@sha256:...#" \
    epcrm-test.yaml > /tmp/epcrm-test.rendered.yaml
./secrets.sh backend && ./secrets.sh storage
kubectl -n crm-test delete job crm-migrate --ignore-not-found   # a Job's template is immutable
kubectl apply -f /tmp/epcrm-test.rendered.yaml
kubectl -n crm-test wait --for=condition=complete job/crm-migrate --timeout=600s
```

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
tenants hold synthetic data only. Point `EMAIL_BACKEND` at SMTP once a relay is approved.
