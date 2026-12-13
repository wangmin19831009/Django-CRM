from gettext import GNUTranslations
from io import BytesIO

import pytest
from babel.messages.catalog import Catalog
from babel.messages.mofile import write_mo
from babel.messages.pofile import write_po
from django.utils import translation
from django.utils.cache import has_vary_header

from eduplus.oidc import UNAVAILABLE
from scripts.localize import (
    LOCALES,
    catalog_path,
    compile_catalog,
    extract_messages,
    read_catalog,
)

TASKS_URL = "/api/tasks/"
INVALID_ID = "'%(value)s' is not a valid id."


@pytest.mark.parametrize(
    ("header", "language", "required"),
    [
        (None, "en", "This field is required."),
        ("en", "en", "This field is required."),
        ("fr", "en", "This field is required."),
        ("zh-CN", "zh-hans", "该字段是必填项。"),
        ("zh-TW", "zh-hant", "此為必需欄位。"),
        ("ja", "ja", "この項目は必須です。"),
        ("ko", "ko", "이 필드는 필수 항목입니다."),
        ("en;q=0.3, zh-TW;q=0.9", "zh-hant", "此為必需欄位。"),
    ],
)
def test_required_field_uses_header(admin_client, settings, header, language, required):
    admin_client.cookies[settings.LANGUAGE_COOKIE_NAME] = "ja"
    session = admin_client.session
    session["django_language"] = "ko"
    session.save()
    headers = {} if header is None else {"Accept-Language": header}

    with translation.override("ko"):
        response = admin_client.post(TASKS_URL, {}, format="json", headers=headers)
        assert translation.get_language() == "ko"
    assert response.status_code == 400
    assert response.json()["errors"]["title"] == [required]
    assert response.headers["Content-Language"] == language
    assert has_vary_header(response, "Accept-Language")


def test_custom_validator_uses_project_catalog(admin_client, settings, tmp_path):
    catalog = Catalog(locale="zh_Hans", fuzzy=False)
    catalog.add(INVALID_ID, "“%(value)s”不是有效的 ID。")
    path = tmp_path / "zh_Hans" / "LC_MESSAGES" / "django.mo"
    path.parent.mkdir(parents=True)
    with path.open("wb") as output:
        write_mo(output, catalog)
    settings.LOCALE_PATHS = [tmp_path]
    url = f"{TASKS_URL}?tags=missing"

    response = admin_client.get(url, headers={"Accept-Language": "zh-CN"})
    assert response.status_code == 400
    assert response.json()["tags"] == ["“missing”不是有效的 ID。"]

    response = admin_client.get(url)
    assert response.status_code == 400
    assert response.json()["tags"] == ["'missing' is not a valid id."]


@pytest.fixture(scope="module")
def source_msgids():
    return {
        (message.context, message.id) for message in extract_messages() if message.id
    }


@pytest.mark.parametrize("locale", LOCALES)
def test_catalog_has_every_source_message(locale, source_msgids):
    path = catalog_path(locale)
    entries = {
        (message.context, message.id): message
        for message in read_catalog(path)
        if message.id
    }
    assert not source_msgids - entries.keys(), (
        f"Run scripts/localize.py extract for {locale}"
    )
    for key in source_msgids:
        message = entries[key]
        forms = message.string if message.pluralizable else (message.string,)
        assert all(forms) and not message.fuzzy, (locale, message.id)


@pytest.mark.parametrize(
    ("locale", "opening"),
    [
        ("en", "We could not open that organization."),
        ("zh-hans", "无法打开该组织。"),
        ("zh-hant", "無法開啟該組織。"),
        ("ja", "その組織を開けませんでした。"),
        ("ko", "해당 조직을 열 수 없습니다."),
    ],
)
def test_eduplus_unavailable_organization_uses_request_language(locale, opening):
    with translation.override(locale):
        assert str(UNAVAILABLE).startswith(opening)


@pytest.mark.parametrize("locale", LOCALES)
def test_compiled_catalog_is_current(locale):
    po = catalog_path(locale)
    assert po.with_suffix(".mo").read_bytes() == compile_catalog(po), (
        f"Run scripts/localize.py compile for {locale}"
    )


def test_untranslated_plural_falls_back_to_english(tmp_path):
    po = tmp_path / "django.po"
    catalog = Catalog(locale="zh_Hans", fuzzy=False)
    catalog.add(("%(count)s ticket", "%(count)s tickets"))
    with po.open("wb") as output:
        write_po(output, catalog)

    compiled = GNUTranslations(BytesIO(compile_catalog(po)))
    message = compiled.ngettext("%(count)s ticket", "%(count)s tickets", 2)
    assert message % {"count": 2} == "2 tickets"
