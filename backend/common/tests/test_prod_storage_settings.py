"""Check settings and exercise the real django-storages client without a network."""

from io import BytesIO
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

import pytest
from botocore.response import StreamingBody
from botocore.stub import ANY, Stubber
from django.core.files.storage import default_storage
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings

from common.models import Attachments, CommentFiles, Document, Org
from common.tests.settings_env import load
from invoices.models import InvoiceTemplate
from leads.models import Lead

MINIO = {
    "AWS_S3_ENDPOINT_URL": "https://objects.example.com",
    "AWS_S3_ADDRESSING_STYLE": "path",
    "AWS_ACCESS_KEY_ID": "test-key",
    "AWS_SECRET_ACCESS_KEY": "test-secret",
}
CONSOLE = "django.core.mail.backends.console.EmailBackend"
SES = "django_ses.SESBackend"


@pytest.mark.parametrize("bucket", [None, "", "   "])
def test_prod_requires_bucket(bucket):
    with pytest.raises(ValueError, match="AWS_BUCKET_NAME"):
        load(AWS_BUCKET_NAME=bucket)


@pytest.mark.parametrize("backend", [None, "", "  "])
def test_prod_requires_an_explicit_email_backend(backend):
    with pytest.raises(ValueError, match="EMAIL_BACKEND"):
        load(EMAIL_BACKEND=backend)
    assert (
        load(ENV_TYPE="dev", EMAIL_BACKEND=backend).MAILERS["default"]["BACKEND"]
        == CONSOLE
    )


@pytest.mark.parametrize("backend", ["dummy", "locmem"])
def test_prod_rejects_mail_backends_that_discard(backend):
    with pytest.raises(ValueError, match="EMAIL_BACKEND"):
        load(EMAIL_BACKEND=f"django.core.mail.backends.{backend}.EmailBackend")


def test_endpoint_errors_do_not_carry_credentials():
    secret = "synthetic-secret-value"
    with pytest.raises(ValueError) as caught:
        load(AWS_S3_ENDPOINT_URL=f"https://user:{secret}@objects.example.com:bad/")
    assert secret not in str(caught.value)
    assert caught.value.__cause__ is None and caught.value.__suppress_context__


def test_dev_without_bucket_keeps_local_media():
    config = load(ENV_TYPE="dev", AWS_BUCKET_NAME=None)
    assert config.MEDIA_ROOT == f"{config.BASE_DIR}/media"
    assert config.MEDIA_URL == "/media/"
    assert not hasattr(config, "STORAGES")


@pytest.mark.parametrize("env", ["dev", "staging", "prod"])
def test_bucket_selects_private_s3_independent_of_environment(env):
    config = load(ENV_TYPE=env)
    assert (
        config.STORAGES["default"]["BACKEND"]
        == "storages.backends.s3boto3.S3Boto3Storage"
    )
    assert "staticfiles" in config.STORAGES
    assert config.AWS_STORAGE_BUCKET_NAME == "test-bucket"
    assert config.AWS_LOCATION == "media"
    assert config.AWS_S3_FILE_OVERWRITE is False
    assert config.AWS_QUERYSTRING_AUTH is True
    assert config.AWS_QUERYSTRING_EXPIRE == 3600
    assert config.AWS_DEFAULT_ACL is None
    assert not hasattr(config, "AWS_S3_CUSTOM_DOMAIN")
    assert not hasattr(config, "MEDIA_URL")
    assert config.AWS_S3_ENDPOINT_URL is None
    assert config.AWS_S3_ADDRESSING_STYLE == "virtual"
    assert config.AWS_S3_SIGNATURE_VERSION == "s3v4"
    assert config.AWS_S3_VERIFY is None
    assert config.AWS_S3_REGION_NAME == "us-east-1"
    assert config.AWS_ACCESS_KEY_ID is config.AWS_SECRET_ACCESS_KEY is None


def test_region_preserves_existing_aws_deployments():
    assert load(AWS_SES_REGION_NAME="ap-south-1").AWS_S3_REGION_NAME == "ap-south-1"
    config = load(AWS_SES_REGION_NAME="ap-south-1", AWS_S3_REGION_NAME="eu-west-1")
    assert config.AWS_S3_REGION_NAME == "eu-west-1"


@pytest.mark.parametrize("dsn", [None, "", " "])
def test_prod_minio_and_console_keep_security_without_sentry(dsn):
    with patch("sentry_sdk.init") as init:
        config = load(
            **MINIO,
            EMAIL_BACKEND=CONSOLE,
            DEBUG="True",
            SENTRY_DSN=dsn,
            ALLOWED_HOSTS="api.example.com",
        )
    init.assert_not_called()
    assert config.MAILERS == {"default": {"BACKEND": CONSOLE}}
    assert config.DEBUG is False
    assert config.SESSION_COOKIE_DOMAIN is None
    assert config.SESSION_COOKIE_SECURE and config.SESSION_COOKIE_HTTPONLY
    assert config.CSRF_COOKIE_SECURE and config.CSRF_COOKIE_HTTPONLY
    assert "django.middleware.csrf.CsrfViewMiddleware" in config.MIDDLEWARE
    assert config.ALLOWED_HOSTS == ["api.example.com"]


def test_production_smtp_and_cookie_scope():
    config = load(
        EMAIL_BACKEND="django.core.mail.backends.smtp.EmailBackend",
        EMAIL_PORT="2525",
        SESSION_COOKIE_DOMAIN=".example.com",
    )
    assert config.MAILERS["default"]["OPTIONS"]["port"] == 2525
    assert config.SESSION_COOKIE_DOMAIN == ".example.com"


@pytest.mark.parametrize("env", ["dev", "prod"])
def test_only_ses_requires_both_region_settings(env):
    assert load(ENV_TYPE=env).MAILERS["default"]["BACKEND"] == CONSOLE
    region = {
        "AWS_SES_REGION_NAME": "us-east-1",
        "AWS_SES_REGION_ENDPOINT": "email.us-east-1.amazonaws.com",
    }
    for missing in region:
        with pytest.raises(ValueError, match=missing):
            load(ENV_TYPE=env, EMAIL_BACKEND=SES, **{**region, missing: " "})
    config = load(ENV_TYPE=env, EMAIL_BACKEND=SES, **region)
    assert config.MAILERS == {"default": {"BACKEND": SES}}


@pytest.mark.parametrize(
    "key,value",
    [
        ("AWS_BUCKET_NAME", "bucket/folder"),
        ("AWS_S3_REGION_NAME", "not a region"),
        ("AWS_ACCESS_KEY_ID", "alone"),
        ("AWS_SECRET_ACCESS_KEY", "alone"),
        ("AWS_S3_ADDRESSING_STYLE", "host"),
        ("AWS_S3_SIGNATURE_VERSION", "unsigned"),
        ("AWS_S3_ENDPOINT_URL", "objects.example.com"),
        ("AWS_S3_ENDPOINT_URL", "https://objects.example.com:bad"),
        ("AWS_S3_ENDPOINT_URL", "http://objects.example.com"),
        ("AWS_S3_VERIFY", "false"),
        ("AWS_S3_VERIFY", "not-a-bundle"),
        ("AWS_QUERYSTRING_EXPIRE", "0"),
        ("AWS_QUERYSTRING_EXPIRE", "3601"),
        ("AWS_QUERYSTRING_EXPIRE", "0.5"),
    ],
)
def test_reject_bad_storage_config(key, value):
    with pytest.raises(ValueError, match=key):
        load(**{key: value})


def test_verify_and_signature_options(tmp_path):
    bundle = tmp_path / "ca.pem"
    bundle.touch()
    config = load(AWS_S3_VERIFY=str(bundle), AWS_S3_SIGNATURE_VERSION="s3")
    assert config.AWS_S3_VERIFY == str(bundle)
    assert config.AWS_S3_SIGNATURE_VERSION == "s3"
    assert load(AWS_S3_VERIFY="True").AWS_S3_VERIFY is True


@pytest.mark.parametrize(
    "model,field",
    [
        (Attachments, "attachment"),
        (Document, "document_file"),
        (Org, "logo"),
        (InvoiceTemplate, "logo"),
        (CommentFiles, "comment_file"),
    ],
)
def test_concurrent_uploads_select_distinct_keys_before_either_write(model, field):
    upload = model._meta.get_field(field)
    assert upload.generate_filename(model(), "same.png") != upload.generate_filename(
        model(), "same.png"
    )


@pytest.fixture
def s3():
    config = load(**MINIO, AWS_QUERYSTRING_EXPIRE="90")
    options = {k: v for k, v in vars(config).items() if k.startswith("AWS_")}
    with override_settings(
        STORAGES=config.STORAGES,
        GZIP_CONTENT_TYPES=config.GZIP_CONTENT_TYPES,
        **options,
    ):
        with Stubber(default_storage.connection.meta.client) as stub:
            yield stub
            stub.assert_no_pending_responses()


def _round_trip(stub, key, body):
    obj = {"Bucket": "test-bucket", "Key": key}
    stub.add_client_error(
        "head_object", "404", http_status_code=404, expected_params=obj
    )
    stub.add_response(
        "put_object",
        {},
        {
            **obj,
            "Body": ANY,
            "ContentType": "text/css",
            "CacheControl": "private, no-store",
            "ContentEncoding": "identity",
            "ChecksumAlgorithm": ANY,
        },
    )
    for _ in range(2):
        stub.add_response("head_object", {"ContentLength": len(body)}, obj)
    stub.add_response("get_object", {"Body": StreamingBody(BytesIO(body), len(body))})


def _check_signature(url):
    query = parse_qs(url.query)
    assert url.netloc == "objects.example.com"
    assert query["X-Amz-Algorithm"] == ["AWS4-HMAC-SHA256"]
    assert query["X-Amz-Expires"] == ["90"]
    assert query["X-Amz-Signature"]


def test_private_round_trip_and_presign(s3):
    body = b"body {color: red}"
    name = "docs/sample.css"
    _round_trip(s3, f"media/{name}", body)
    s3.add_response(
        "delete_object", {}, {"Bucket": "test-bucket", "Key": f"media/{name}"}
    )

    assert (
        default_storage.save(name, SimpleUploadedFile(name, body, "text/css")) == name
    )
    with default_storage.open(name) as stored:
        assert stored.read() == body
    url = urlsplit(default_storage.url(name))
    assert url.path == "/test-bucket/media/docs/sample.css"
    _check_signature(url)
    default_storage.delete(name)


def test_attachment_api_checks_parent_before_storage(
    s3, org_a, user_profile, user_client, org_b_client
):
    body = b"body {color: red}"
    _round_trip(s3, ANY, body)
    lead = Lead.objects.create(title="Storage test", org=org_a)
    lead.assigned_to.add(user_profile)
    response = user_client.post(
        f"/api/leads/{lead.pk}/",
        {"lead_attachment": SimpleUploadedFile("note.css", body, "text/css")},
        format="multipart",
    )
    assert response.status_code == 200
    attachment = response.json()["attachments"][0]
    url = urlsplit(attachment["file_path"])
    assert url.path.startswith("/test-bucket/media/attachments/")
    _check_signature(url)
    path = f"/api/attachments/{attachment['id']}/download/"
    response = user_client.get(path)
    assert response.status_code == 200
    assert b"".join(response.streaming_content) == body
    assert org_b_client.get(path).status_code == 404
