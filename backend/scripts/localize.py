"""Extract backend messages and compile the Django catalogs with Babel."""

import argparse
import ast
import os
from io import BytesIO
from pathlib import Path

from babel.messages.catalog import Catalog
from babel.messages.mofile import write_mo
from babel.messages.pofile import read_po, write_po

BACKEND = Path(__file__).resolve().parents[1]
LOCALE_DIR = BACKEND / "locale"
LOCALES = ("zh_Hans", "zh_Hant", "ja", "ko")
EXCLUDED_DIRS = {"__pycache__", "management", "migrations", "scripts", "tests"}

KEYWORDS = {
    "_": (False, 1),
    "gettext": (False, 1),
    "gettext_lazy": (False, 1),
    "gettext_noop": (False, 1),
    "ngettext": (False, 2),
    "ngettext_lazy": (False, 2),
    "pgettext": (True, 1),
    "pgettext_lazy": (True, 1),
    "npgettext": (True, 2),
    "npgettext_lazy": (True, 2),
}


def extract_messages():
    catalog = Catalog(project="BottleCRM", fuzzy=False)
    for directory, subdirs, filenames in os.walk(BACKEND):
        subdirs[:] = sorted(
            d for d in subdirs if not d.startswith(".") and d not in EXCLUDED_DIRS
        )
        for filename in sorted(filenames):
            if not filename.endswith(".py") or filename.startswith("test_"):
                continue
            if filename in {"conftest.py", "tests.py"} or filename.endswith(
                "_tests.py"
            ):
                continue
            path = Path(directory, filename)
            relative = path.relative_to(BACKEND).as_posix()
            tree = ast.parse(path.read_bytes(), filename=relative)
            aliases = dict(KEYWORDS)
            marked_constants = set()
            for node in ast.walk(tree):
                if (
                    isinstance(node, ast.ImportFrom)
                    and node.module == "django.utils.translation"
                ):
                    for imported in node.names:
                        if imported.name in KEYWORDS:
                            aliases[imported.asname or imported.name] = KEYWORDS[
                                imported.name
                            ]
                if (
                    isinstance(node, ast.Assign)
                    and isinstance(node.value, ast.Call)
                    and isinstance(node.value.func, ast.Name)
                    and node.value.func.id == "gettext_noop"
                ):
                    marked_constants.update(
                        target.id
                        for target in node.targets
                        if isinstance(target, ast.Name)
                    )
            for call in ast.walk(tree):
                if not isinstance(call, ast.Call):
                    continue
                func = call.func
                if isinstance(func, ast.Name):
                    signature = aliases.get(func.id)
                elif isinstance(func, ast.Attribute):
                    signature = KEYWORDS.get(func.attr)
                else:
                    signature = None
                if signature is None:
                    continue
                has_context, count = signature
                args = call.args[: count + has_context]
                if (
                    isinstance(func, ast.Attribute)
                    and func.attr == "gettext"
                    and args
                    and isinstance(args[0], ast.Name)
                    and args[0].id in marked_constants
                ):
                    continue
                if len(args) != count + has_context or any(
                    not isinstance(arg, ast.Constant) or not isinstance(arg.value, str)
                    for arg in args
                ):
                    raise ValueError(f"{relative}:{call.lineno}: use a literal msgid")
                values = [arg.value for arg in args]
                context = values.pop(0) if has_context else None
                msgid = values[0] if count == 1 else tuple(values)
                catalog.add(msgid, locations=[(relative, call.lineno)], context=context)
    return catalog


def read_catalog(path):
    with path.open("rb") as source:
        return read_po(source, abort_invalid=True)


def compile_catalog(path):
    catalog = read_catalog(path)
    errors = [
        f"{message.id!r}: {error}"
        for message, problems in catalog.check()
        for error in problems
    ]
    if errors:
        raise ValueError(f"{path}: " + "; ".join(errors))
    for message in list(catalog):
        if message.pluralizable and not all(message.string):
            # Let gettext choose the English plural when no translation is ready.
            catalog.delete(message.id, context=message.context)
    output = BytesIO()
    write_mo(output, catalog)
    return output.getvalue()


def catalog_path(locale):
    return LOCALE_DIR / locale / "LC_MESSAGES" / "django.po"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["extract", "compile"])
    command = parser.parse_args().command
    template = extract_messages() if command == "extract" else None
    for locale in LOCALES:
        path = catalog_path(locale)
        if template is not None:
            catalog = (
                read_catalog(path)
                if path.exists()
                else Catalog(locale=locale, project="BottleCRM", fuzzy=False)
            )
            catalog.update(template, no_fuzzy_matching=True, update_creation_date=False)
            path.parent.mkdir(parents=True, exist_ok=True)
            with path.open("wb") as dest:
                write_po(dest, catalog, sort_output=True, ignore_obsolete=True)
        else:
            path.with_suffix(".mo").write_bytes(compile_catalog(path))


if __name__ == "__main__":
    main()
