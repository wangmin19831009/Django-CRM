# Production deployment

Neither `docker-compose.yml` nor the repo-root `Dockerfile` builds a production-hardened
deployment out of the box. See the warning in [Docker](docker.md). This page covers what
changes: the process that serves requests, how static files are handled, what sits in front of
Django, and which environment variables the codebase itself treats as security-relevant. It
assumes you already have a working install per [Manual setup](../getting-started/manual-setup.md)
or [Docker](docker.md) and a PostgreSQL role configured per
[PostgreSQL and RLS](postgresql-and-rls.md).

## Before you start

The root `Dockerfile` puts the virtual environment on `PATH`. The Compose entrypoint
runs migrations, creates a default admin if needed, collects static files and starts
Uvicorn. In production, separate the setup steps from the server command so they run
once per release rather than once per replica.

Whatever you run it as, apply migrations and collect static files before serving traffic:

```bash
cd backend
uv run python manage.py migrate
uv run python manage.py collectstatic --noinput
```

## Application server

To serve the [EduPlus2 MCP server](../integrations/eduplus2.md#mcp-server) and the
Django API on one port, run this from `backend/`:

```bash
DB_POOL_ENABLED=true uv run uvicorn crm.asgi:application --host 0.0.0.0 --port 8000 --workers 3 --lifespan on
```

Keep lifespan enabled: each worker starts the MCP session manager there. The transport is
stateless, so the load balancer need not pin a client to one worker. Forward `/mcp` and
`/.well-known/oauth-protected-resource/mcp` to this process, preserving the public
`Host` and `Authorization` headers. Size the database pool before going live.

For a REST-only deployment, you can still use Gunicorn with WSGI:

```bash
uv run gunicorn crm.wsgi:application --bind 0.0.0.0:8000 --workers 3 --threads 4
```

This bounds the API's database connections to 12 per host (workers × threads), plus
whatever Celery uses. WSGI and Django's development server do not expose MCP.

## Database connections

Under ASGI, Django runs each request in its own thread-sensitive executor, and each of those gets
its own thread-local database connection. Nothing caps that. A burst of concurrent requests
becomes a burst of PostgreSQL backends, and `max_connections` (default `100`) is reached long
before the application itself is under strain. This project has hit that in production.

Set `DB_POOL_ENABLED=true` to put a bounded `psycopg_pool` pool in front of the database.
`DB_POOL_MAX_SIZE` (default `10`) is the ceiling per process. Size it deliberately: the pool is
per process, so peak usage is roughly `DB_POOL_MAX_SIZE × (uvicorn workers + Celery prefork
children)`. See [Environment variables](../reference/environment-variables.md#connection-pooling)
for the arithmetic and a worked example.

Two things to know before enabling it:

- **The pool requires psycopg 3.** That is what this project depends on
  (`psycopg[binary,pool]`); Django raises `ImproperlyConfigured` if pool options are set under
  psycopg2. Nothing to do unless you have pinned the driver yourself.
- **Do not hand-roll the pool configuration.** Tenant isolation depends on `app.current_org`, a
  session-scoped PostgreSQL setting that survives the transaction and the request. `psycopg_pool`
  does not clear session state when a connection is returned, so a pool without the project's
  `reset` callback serves one tenant's data to the next borrower of that connection. Setting
  `DB_POOL_ENABLED=true` wires the callback in for you. Writing your own `OPTIONS["pool"]` block
  without it is a cross-tenant data leak.

An external pooler is a reasonable alternative, with one hard constraint: it must run in
**session** mode. Transaction-mode pooling (PgBouncer's default) does not keep session settings
across statements, which silently breaks the RLS context this application relies on for tenant
isolation.

## Static files

`whitenoise.middleware.WhiteNoiseMiddleware` is in `MIDDLEWARE` (immediately after
`SecurityMiddleware`), and `STATICFILES_STORAGE` is set to
`whitenoise.storage.CompressedManifestStaticFilesStorage`. This means Django itself serves static
assets, compressed and content-hashed, directly from the WSGI/ASGI process; you do not need a
separate static file server or a reverse-proxy `location /static/` block for correctness. Static
files are collected to `STATIC_ROOT` (`backend/staticfiles/`, i.e. `BASE_DIR/staticfiles`) under
`STATIC_URL = "/static/"` by `manage.py collectstatic`, which you must run yourself. Gunicorn
does not run it for you (the Docker Compose entrypoint does, but only because
`docker/backend/entrypoint.sh` calls it explicitly on every start).

## Private uploads

Set `ENV_TYPE=prod` and provide a private S3-compatible bucket. Production refuses to start
without it. On AWS, leave the endpoint unset, use virtual addressing and set the bucket region.
Use an instance role where available. For MinIO, configure every API and Celery process with
the same settings, for example:

```dotenv
ENV_TYPE=prod
AWS_BUCKET_NAME=crm-uploads
AWS_S3_REGION_NAME=us-east-1
AWS_S3_ENDPOINT_URL=https://objects.example.com
AWS_S3_ADDRESSING_STYLE=path
AWS_S3_SIGNATURE_VERSION=s3v4
AWS_S3_VERIFY=true
AWS_QUERYSTRING_EXPIRE=300
EMAIL_BACKEND=django.core.mail.backends.smtp.EmailBackend
```

Inject `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` together as secrets. Use the MinIO
**API** origin, not the console. Its certificate must be trusted by pods and browsers. Both
must reach this exact origin: preserve the host, path and query through any proxy. The
signature covers the request, so changing the host after signing breaks downloads.

Create the bucket in advance and disable anonymous access. Attach this identity policy to the
application account, replacing `crm-uploads` in both resources. The bucket listing permission
lets the storage backend distinguish a missing key from a forbidden one before writing.
Object permissions are limited to the media prefix.

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["s3:ListBucket"],
      "Resource": "arn:aws:s3:::crm-uploads"
    },
    {
      "Effect": "Allow",
      "Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject", "s3:AbortMultipartUpload"],
      "Resource": "arn:aws:s3:::crm-uploads/media/*"
    }
  ]
}
```

Do not serve `/media/` from a proxy. Django checks record access before streaming a download
or returning a short-lived signed URL. Exclude signed query strings from logs and caches.
When moving from disk, copy the contents of `MEDIA_ROOT` under `media/` with the same relative
paths before switching. Existing bucket keys stay valid. See the
[storage settings table](../reference/environment-variables.md#private-uploads) and
[opt-in live check](../contributing/testing.md#markers).

**Upgrading from forced SES:** set `EMAIL_BACKEND=django_ses.SESBackend` explicitly to retain
delivery, plus both SES region settings. Otherwise configure [SMTP](email-and-celery.md#smtp-and-mailtrap).
Production refuses to start without `EMAIL_BACKEND`. Choosing the console backend there is
explicit and writes messages, including login links, to logs. MinIO credentials are
not AWS SES credentials. Sentry is optional and starts only with a nonblank `SENTRY_DSN`.

## Reverse proxy

Nothing in `backend/crm/settings.py` terminates TLS, and `SECURE_PROXY_SSL_HEADER` is set only
when you opt in with `TRUST_PROXY_SSL_HEADER=true` (see
[Environment variables](../reference/environment-variables.md)). Concretely: if you terminate TLS at a
reverse proxy (nginx, Caddy, or similar) and forward plain HTTP to Gunicorn/Uvicorn, Django's
`request.is_secure()` will report `False` for every request unless that variable is set and your
proxy overwrites `X-Forwarded-Proto`. `SECURE_HSTS_SECONDS = 31536000`
(one year), `SECURE_HSTS_INCLUDE_SUBDOMAINS = True`, `SECURE_HSTS_PRELOAD = True` and
`SECURE_CONTENT_TYPE_NOSNIFF = True` are all set unconditionally in `backend/crm/settings.py`, but
Django's `SecurityMiddleware` only emits the `Strict-Transport-Security` header on requests it
considers secure, so without `SECURE_PROXY_SSL_HEADER` configured correctly for your proxy, that
HSTS configuration silently never takes effect.

Point your proxy at whichever port your application server binds (`8000` in the examples above),
and route `/` there. There's no repo-provided proxy config (nginx site file, Caddyfile, or
similar) to point to. The specifics are yours to write, with one requirement: the proxy's access
log records the calendar feed, invoice, estimate and survey links, whose path carries a working
credential. The application redacts its own logs but cannot reach the proxy's. See
[Public-link tokens in logs](security-hardening.md#public-link-tokens-in-logs) for an nginx
`log_format` that does it.

The URLs the API hands out for use somewhere else are built from `DOMAIN_NAME`, not from the request
that reached it: the web form embed snippets and the form's submit URL and, from django-crm 1.13.0,
the task calendar feed URL (`/api/public/calendar/<token>.ics`, see
[API: Tasks](../api/tasks.md#calendar-feed)). The feed URL is pasted into Google Calendar or
Outlook, which fetch it from the internet, and the snippet onto a customer's site, so
`DOMAIN_NAME` has to be the API's public origin, for example `https://api.example.com`. The web app
asks for these from its own server at `PUBLIC_DJANGO_API_URL`, which may be an internal address such
as the compose file's `http://backend:8000`; that no longer leaks into the URLs it shows. With
`ENV_TYPE` set to anything but `dev`, the backend refuses to start when `DOMAIN_NAME` is a loopback
or non-absolute URL.

## Required settings

`backend/crm/settings.py` reads these from the environment at import time (i.e. at process
startup, not per-request):

| Variable | Behavior |
|---|---|
| `ENV_TYPE` | Set `prod`. Supply `AWS_BUCKET_NAME` as described above. Session and CSRF cookies are Secure and HttpOnly; leave `SESSION_COOKIE_DOMAIN` unset for host-only sessions. |
| `SECRET_KEY` | Use a unique random key of at least 32 bytes. Non-dev startup rejects the development key, a blank value or a short key. |
| `DEBUG` | Forced off in production. The `devlogin` command remains debug-only. |
| `ALLOWED_HOSTS` | A comma-separated environment variable: `os.environ.get("ALLOWED_HOSTS", "localhost,127.0.0.1").split(",")`. Set it to the hostname(s) you'll actually be served on, e.g. `ALLOWED_HOSTS=crm.example.com`. |
| `CSRF_TRUSTED_ORIGINS` | Also comma-separated: `os.environ.get("CSRF_TRUSTED_ORIGINS", "").split(",")`, empty by default. Django requires each entry to include a scheme (e.g. `https://crm.example.com`), not a bare hostname. |

A few more the same module reads, worth setting deliberately rather than leaving at their
defaults: `CORS_ALLOWED_ORIGINS` (comma-separated, defaults to the two local dev frontend
origins) and `CORS_ALLOW_ALL` (`CORS_ORIGIN_ALLOW_ALL`, `.env.docker` sets this `True` for local
development. Leave it `False` in production and rely on `CORS_ALLOWED_ORIGINS` instead), and
`FRONTEND_URL`, which is interpolated into every emailed link (magic-link sign-in, the
customer's invoice and estimate portal, the CSAT survey, internal notifications) and so needs to
point at your real, public hostname. `FRONTEND_URL` is now checked at startup: with `ENV_TYPE`
set to anything but `dev`, a loopback or non-absolute value raises rather than mailing a dead
link to a customer. `DOMAIN_NAME`, the API's own public origin, is checked the same way (see
above).
