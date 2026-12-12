"""Send only fixed CRM routes and validated arguments through Django."""

import json
import sys
from datetime import timedelta
from http import HTTPStatus
from io import BytesIO
from urllib.parse import urlencode, urlsplit
from uuid import UUID

from django.conf import settings
from django.core.handlers.wsgi import WSGIHandler
from django.db import transaction

from common.serializer import OrgAwareRefreshToken

_handler = WSGIHandler()


class ApiError(Exception):
    pass


def _message(value):
    if isinstance(value, dict):
        for key in ("errors", "detail", "message", "non_field_errors"):
            if key in value:
                return _message(value[key])
        return "; ".join(f"{key}: {_message(item)}" for key, item in value.items())
    if isinstance(value, list):
        return "; ".join(map(_message, value))
    return str(value)


def _access_token(profile):
    # SimpleJWT registers every refresh in OutstandingToken. Keep neither a
    # reusable refresh credential nor a row per tool call.
    with transaction.atomic():
        access = OrgAwareRefreshToken.for_user_and_org(
            profile.user, profile.org, profile
        ).access_token
        transaction.set_rollback(True)
    access.set_exp(lifetime=timedelta(seconds=60))
    return str(access)


def request(profile, method, path, params):
    url = urlsplit(settings.EDUPLUS_MCP_RESOURCE)
    body = b"" if method == "GET" else json.dumps(params).encode()
    environ = {
        "REQUEST_METHOD": method,
        "PATH_INFO": "/api/" + path,
        "SCRIPT_NAME": "",
        "QUERY_STRING": urlencode(params) if method == "GET" else "",
        "SERVER_NAME": url.hostname,
        "SERVER_PORT": str(url.port or (443 if url.scheme == "https" else 80)),
        "SERVER_PROTOCOL": "HTTP/1.1",
        "HTTP_HOST": url.netloc,
        "HTTP_ACCEPT": "application/json",
        "HTTP_AUTHORIZATION": "Bearer " + _access_token(profile),
        "CONTENT_TYPE": "application/json",
        "CONTENT_LENGTH": str(len(body)),
        "wsgi.input": BytesIO(body),
        "wsgi.url_scheme": url.scheme,
        "wsgi.version": (1, 0),
        "wsgi.errors": sys.stderr,
        "wsgi.multithread": True,
        "wsgi.multiprocess": True,
        "wsgi.run_once": False,
    }
    response = _handler(environ, lambda status, headers: None)
    try:
        status = response.status_code
        if not (200 <= status < 300 or 400 <= status < 500):
            raise ApiError("CRM request failed.")
        if not response.get("Content-Type", "").startswith("application/json"):
            raise ApiError(
                HTTPStatus(status).phrase if status >= 400 else "Invalid CRM response."
            )
        data = json.loads(response.content)
        if status >= 400 or data.get("error") or data.get("errors"):
            raise ApiError(_message(data) or "CRM request failed.")
        if path == "tasks/":
            data["id"] = str(UUID(response["Location"].rstrip("/").split("/")[-1]))
        return data
    finally:
        response.close()
