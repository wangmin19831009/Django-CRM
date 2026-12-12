# Backend translations

Send `Accept-Language: zh-CN` on an API request to get Simplified Chinese
validation messages. The API supports `en`, `zh-CN`, `zh-TW`, `ja` and `ko`.
Django selects the `zh-hans` and `zh-hant` catalogs for the two Chinese variants.
It ignores language cookies and session preferences. With no supported header
value, responses stay in English, including requests made by MCP tools.

Django and DRF already supply translations for built-in errors such as
“This field is required.” CRM messages use their English text until the
corresponding catalog has a translation.

## Mark a new message

Use `gettext` inside a request and `gettext_lazy` for a module or class constant
that must resolve when the request uses it. Import either as `_`. Mark the full
sentence, then interpolate named placeholders so translators can reorder them.

```python
from django.utils.translation import gettext as _
from rest_framework.exceptions import ValidationError

raise ValidationError(_("Select at most %(limit)s tickets.") % {"limit": limit})
```

Keep the existing English text, including punctuation. Translate human-readable
errors, not response keys, error codes, field names, stored values, protocol
fields, or audit and log messages. Email and PDF templates are outside these
catalogs.

## Refresh the catalogs

Run from `backend/`:

```bash
uv run python scripts/localize.py extract
uv run python scripts/localize.py compile
uv run pytest common/tests/test_i18n.py --no-cov
```

Extraction updates the four `locale/*/LC_MESSAGES/django.po` files, retaining
translations for unchanged message IDs and leaving new entries blank. After
editing a `.po`, recompile its `.mo`. Include both files in the same change.
The wheel ships the compiled catalogs; Babel is a dev dependency and GNU
gettext is not needed.
