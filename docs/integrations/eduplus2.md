# EduPlus2

Use EduPlus2 on a deployment where EduPlus handles sign-in and subscriptions. Enabling it
turns off Google sign-in, magic links, OTP and self-service organization creation. Existing
organizations without an active EduPlus mapping cannot use the CRM in this mode. CRM still
controls membership and roles.

## Configure the backend

1. Register the app and the exact frontend callback URL in the EduPlus developer console.
   Confirm that each tenant's OAuth client accepts that URL.
2. Create the webhook described below and save its secret when the console shows it.
3. Generate a Fernet key once. From `backend/`, write it directly to a new file outside
   the checkout, then transfer it to your secret manager:

    ```sh
    umask 077
    uv run python -c 'from pathlib import Path; from cryptography.fernet import Fernet; (Path.home() / "eduplus.key").open("xb").write(Fernet.generate_key())'
    ```

4. Set the same environment on all API instances and Celery workers:

    | Variable | Value |
    | --- | --- |
    | `EDUPLUS_ENABLED` | `true` to enable, otherwise defaults to `false` |
    | `EDUPLUS_ISSUER` | Exact HTTPS Keycloak realm issuer, without a trailing slash |
    | `EDUPLUS_MCP_AUDIENCE` | Dedicated access-token audience, for example `crm-mcp` |
    | `EDUPLUS_MCP_RESOURCE` | Public MCP URL, for example `https://crm.example.org/mcp` |
    | `EDUPLUS_APP_ID` | Numeric application ID, not the tenant or OAuth client ID |
    | `EDUPLUS_WEBHOOK_SECRET` | Webhook signing secret from the console |
    | `EDUPLUS_CREDENTIAL_KEY` | Fernet key generated above, as text |
    | `EDUPLUS_OIDC_REDIRECT_URI` | Registered frontend callback URL |

    Keep the Fernet key with your recovery secrets. Replacing it without re-encrypting
    stored credentials makes them unreadable. Use a stable production Django `SECRET_KEY`.

5. Run `uv run python manage.py migrate` from `backend/` and restart the API and workers.

## Activate the webhook

Set the destination to **`POST /api/eduplus/webhook/`** on the public HTTPS API origin,
including the trailing slash. Keep the server clock synchronized. Forward the original
body and all `X-EduPlus-*` headers, and disable body logging at the proxy: the payload
can contain client secrets.

Select these events explicitly:

- `subscription.created`, `subscription.suspended`, `subscription.reactivated`,
  `subscription.terminated`, `subscription.expired`, `subscription.renewed`,
  `subscription.expiring`, `subscription.plan_changed`
- `credential.created`, `credential.rotated`, `credential.revoked`, `credential.repaired`

Run a production-environment test in the console before activating. A signed mock returns
`{"mock": true}` without provisioning anything. A 401 means the signature or five-minute
timestamp check failed. Check the signing secret, clock and proxy first. The test carries sample
data, so its payload is not checked against this deployment's app id and issuer. A real event
that fails those checks gets 422, and the API log names the failing fields (never their values).

### Event ordering

A strictly newer event for the current subscription is authoritative, and an older one is
stale, with one exception: termination is final, so a late termination of the current
subscription still ends it, and no later event can restore that subscription. CRM also
remembers terminated IDs per tenant for stale or mismatched terminations; reusing one
returns 422 without granting admin access. Only an active or already suspended
subscription can be suspended. Only creation and renewal set `expires_at`, and renewal
must extend any stored expiry. A replacement subscription is ordered by a later
`subscribed_at`, and its event must not be older than the last recorded subscription timestamp. A redelivered
`subscription.created` for the current subscription never changes its status.

Credential timestamps must increase per client, even for inactive clients, and CRM
records revocations for unknown client IDs so delayed events cannot restore them.

Events in the same second cannot be ordered reliably. At an equal timestamp a credential
revocation applies while an issuance, rotation or repair of that client is stale, and a
suspension, expiry or termination of the current subscription applies while its
reactivation or renewal is stale (renewing an active subscription still applies, and reactivating one is rejected). A
restriction rejected as an invalid transition still records its time.

## Verify provisioning and sign-in

A real `subscription.created` creates one organization and grants its original user actor
the initial CRM admin role once. If the response is 422 with `outcome: incomplete`, the
organization exists but the actor lacks a user subject. Have the platform operator redeliver
the creation event with the original user actor from initialization monitoring. Redelivery
can complete setup after a suspension without restoring access or replacing newer
credentials. It does not promote a second admin or reverse a local demotion.

To give a member access, use the CRM admin **Add user** flow with their verified EduPlus
email and the CRM role they should have. On first sign-in, the signed ID token must
contain that email and `email_verified: true`. CRM checks for a single matching account
(ignoring case) with an active human membership in this organization and no existing
EduPlus link. The audit log records **EduPlus Identity Bound**. Later logins use the
linked subject, even if the email changes. Signing in never creates members or assigns roles.

### Sign-in from the EduPlus workbench

Open EPCRM from the EduPlus workbench to sign in directly to your organization. If
you're signing in at `/login`, enter your organization code. Ask your organization
administrator for the code if you don't know it. The workbench opens the organization's
entry path, `/login/{tenant_code}`. Both entry points use the OIDC Authorization
Code flow with PKCE. If you're already signed in, CRM takes you home. Sign out first
to use another account.

To move between organizations you already belong to, choose **Switch organization**
under your organization's name in the sidebar. On a phone browser, open the menu
first. The picker lists your organizations and marks the one you're using.

The frontend posts `tenant_code` to `/api/auth/eduplus/start/`, stores the returned
`login_ticket` in a Secure, HttpOnly, SameSite=Lax cookie and redirects to `authorize_url`.
On return, it sends `code`, `state` and the ticket to `/api/auth/eduplus/callback/` within
ten minutes and clears the ticket. The backend verifies the tokens, including the ID token
nonce, and returns `access_token`, `refresh_token`, `user` and `org`.

### Restoring access

Suspension, expiry and termination block access without deleting CRM records or changing
roles. Status events must match the current subscription ID. Reactivate a suspended
subscription or renew an expired one. Renewal can also extend an active subscription.
After termination, only `subscription.created` with a new subscription ID can restore
access to the existing organization.

## MCP server

Connect a Streamable HTTP client to **`https://crm.example.org/mcp`** (no trailing slash).
Run the [ASGI command](../self-hosting/production-deploy.md#application-server).
The same Uvicorn workers serve the REST API and stateless MCP requests with JSON responses.
Both MCP settings are required at startup when `EDUPLUS_ENABLED=true`.

1. Set `EDUPLUS_MCP_RESOURCE` to the exact public endpoint and add its hostname to
   `ALLOWED_HOSTS`. An unauthenticated request returns 401 with a `WWW-Authenticate`
   challenge pointing to `/.well-known/oauth-protected-resource/mcp`. That public
   document should advertise the endpoint as `resource` and the exact `EDUPLUS_ISSUER`
   as its authorization server.
2. Ask the EduPlus2 administrator to register a dedicated CRM resource in Keycloak.
   Set `EDUPLUS_MCP_AUDIENCE` to its audience identifier. Configure an Audience mapper
   with that client or custom audience, **Add to access token** on and **Add to ID token**
   off. Assign the mapper's client scope only to authorized clients. The OAuth
   `resource` parameter alone does not guarantee that Keycloak adds this audience.
3. For per-user OAuth, pre-register the client's exact redirect URI and use authorization
   code with PKCE (S256). Request the mapped scope if optional. For delegated exchange,
   the administrator must first authorize the requesting school client for token exchange
   to this audience. Verify that the resulting access token retains the user's `sub` and
   integer tenant `tid`, and includes the configured audience in `aud` (string or array).
   A school sign-in token for another audience will fail.
4. Send the user access token as `Authorization: Bearer` on every request. This endpoint
   is **Bearer-only**. It rejects tokens with any `cnf` claim, including DPoP-bound tokens,
   and does not accept CRM JWTs, personal access tokens or organization API keys.

The subject must already be linked to one active human membership in the subscribed
tenant. MCP uses the member's current CRM permissions and record visibility. Each call
runs through the REST middleware and records the tool, profile, organization, outcome
and target ID when available, without argument text.

| Purpose | Tools |
| --- | --- |
| Accounts | `crm_search_accounts`, `crm_get_account` |
| Contacts | `crm_list_contacts`, `crm_get_contact` |
| Leads | `crm_list_leads`, `crm_get_lead` |
| Deals | `crm_list_opportunities`, `crm_get_opportunity`, `crm_get_pipelines` |
| Writes | `crm_create_lead`, `crm_update_opportunity`, `crm_record_follow_up`, `crm_create_task`, `crm_convert_lead` |

Search and list calls return up to 50 records. For a deal update, use a stage code
from its pipeline. A follow-up logs an interaction; it does not send a message.
Tool annotations are advisory. Configure human approval for writes in the client.
