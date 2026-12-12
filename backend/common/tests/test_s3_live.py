"""Run with S3_LIVE_TEST=1 uv run pytest --no-cov -m s3_live."""

import os
import time
from urllib.parse import urlsplit
from uuid import uuid4

import pytest
import requests
from django.core.files.storage import default_storage
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings

from crm import settings as app
from leads.models import Lead

pytestmark = pytest.mark.s3_live
PAYLOAD = b"private upload\x00\xff"


@pytest.fixture
def live_storage():
    if (
        os.getenv("S3_LIVE_TEST") != "1"
        or not app.AWS_BUCKET_NAME
        or not app.AWS_S3_ENDPOINT_URL
    ):
        pytest.skip("Requires S3_LIVE_TEST=1, AWS_BUCKET_NAME and AWS_S3_ENDPOINT_URL")
    if not app.AWS_ACCESS_KEY_ID or not app.AWS_SECRET_ACCESS_KEY:
        pytest.skip("Set both storage credentials for the live endpoint")
    prefix = f"media/s3-live/{uuid4().hex}"
    with override_settings(STORAGES=app.STORAGES, AWS_LOCATION=prefix):
        assert default_storage.location == prefix
        try:
            yield default_storage
        finally:
            for obj in default_storage.bucket.objects.filter(Prefix=prefix + "/"):
                obj.delete()


def _fetch(url):
    with requests.Session() as http:
        http.trust_env = False
        try:
            return http.get(
                url, verify=app.AWS_S3_VERIFY, timeout=15, allow_redirects=False
            )
        except requests.RequestException:
            pytest.fail("Storage HTTP request failed", pytrace=False)


def test_private_storage_and_attachment_api(
    live_storage, org_a, user_profile, user_client, org_b_client
):
    name = live_storage.save(
        "sample.txt", SimpleUploadedFile("sample.txt", PAYLOAD, "text/plain")
    )
    with live_storage.open(name, "rb") as stored:
        assert stored.read() == PAYLOAD
        assert stored.obj.content_type == "text/plain"

    url = live_storage.url(name)
    reply = _fetch(url)
    assert reply.status_code == 200
    assert reply.content == PAYLOAD
    assert reply.headers["Content-Type"].split(";")[0] == "text/plain"
    key = "X-Amz-Signature=" if "X-Amz-Signature=" in url else "Signature="
    before, marker, after = url.partition(key)
    if not marker:
        pytest.fail("Object URL was not signed")
    changed = "0" if after[0] != "0" else "1"
    tampered = _fetch(before + marker + changed + after[1:])
    assert tampered.status_code == 403
    expired = live_storage.url(name, expire=1)
    time.sleep(2)
    rejected = _fetch(expired)
    assert rejected.status_code == 403
    unsigned = _fetch(urlsplit(url)._replace(query="").geturl())
    assert unsigned.status_code == 403
    live_storage.delete(name)
    assert not live_storage.exists(name)

    lead = Lead.objects.create(title="Storage test", org=org_a)
    lead.assigned_to.add(user_profile)
    response = user_client.post(
        f"/api/leads/{lead.pk}/",
        {"lead_attachment": SimpleUploadedFile("note.txt", PAYLOAD, "text/plain")},
        format="multipart",
    )
    assert response.status_code == 200
    attachment = response.json()["attachments"][0]
    download = _fetch(attachment["file_path"])
    assert download.status_code == 200
    assert download.content == PAYLOAD
    path = f"/api/attachments/{attachment['id']}/download/"
    response = user_client.get(path)
    assert response.status_code == 200
    assert b"".join(response.streaming_content) == PAYLOAD
    assert org_b_client.get(path).status_code == 404
