#!/usr/bin/env python3
"""Verificaciones estáticas para EpiCalc 2x2 (Manifest V3, i18n, CSP, HTML)."""

import json
import os
import re
import sys
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MSG_TOKEN_RE = re.compile(r"__MSG_([A-Za-z0-9_@]+)__")


class SidepanelHTMLParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.ids = set()
        self.i18n_keys = []
        self.i18n_placeholder_keys = []
        self.scripts = []
        self.inline_event_attrs = []
        self.javascript_urls = []
        self._in_script = False
        self._current_script_attrs = None
        self._current_script_body = []

    def handle_starttag(self, tag, attrs):
        attr_map = {}
        for name, val in attrs:
            if name is None:
                continue
            lname = name.lower()
            attr_map[lname] = val

            if lname.startswith("on"):
                self.inline_event_attrs.append((tag, lname))

            if lname in ("href", "src", "action", "formaction") and val:
                if val.strip().lower().startswith("javascript:"):
                    self.javascript_urls.append((tag, lname, val))

            if lname == "id" and val:
                self.ids.add(val)
            elif lname == "data-i18n" and val:
                self.i18n_keys.append(val)
            elif lname == "data-i18n-placeholder" and val:
                self.i18n_placeholder_keys.append(val)

        if tag.lower() == "script":
            self._in_script = True
            self._current_script_attrs = attr_map
            self._current_script_body = []

    def handle_data(self, data):
        if self._in_script:
            self._current_script_body.append(data)

    def handle_endtag(self, tag):
        if tag.lower() == "script" and self._in_script:
            body = "".join(self._current_script_body).strip()
            self.scripts.append(
                {
                    "src": self._current_script_attrs.get("src"),
                    "body": body,
                }
            )
            self._in_script = False
            self._current_script_attrs = None
            self._current_script_body = []


def collect_msg_tokens(obj):
    tokens = []
    if isinstance(obj, dict):
        for v in obj.values():
            tokens.extend(collect_msg_tokens(v))
    elif isinstance(obj, list):
        for item in obj:
            tokens.extend(collect_msg_tokens(item))
    elif isinstance(obj, str):
        tokens.extend(MSG_TOKEN_RE.findall(obj))
    return tokens


def main():
    errors = []

    # 1. Cargar y validar locales
    locales_dir = ROOT / "_locales"
    if not locales_dir.is_dir():
        errors.append("Missing _locales directory.")
        locale_catalogs = {}
    else:
        locale_dirs = sorted(p for p in locales_dir.iterdir() if p.is_dir())
        locale_names = [p.name for p in locale_dirs]
        for required_locale in ("en", "es"):
            if required_locale not in locale_names:
                errors.append(f"Missing required locale directory: _locales/{required_locale}")

        locale_catalogs = {}
        for ldir in locale_dirs:
            msg_path = ldir / "messages.json"
            if not msg_path.is_file():
                errors.append(f"Missing {msg_path.relative_to(ROOT)}")
                continue
            try:
                data = json.loads(msg_path.read_text(encoding="utf-8"))
            except json.JSONDecodeError as exc:
                errors.append(f"Invalid JSON in {msg_path.relative_to(ROOT)}: {exc}")
                continue
            if not isinstance(data, dict):
                errors.append(f"{msg_path.relative_to(ROOT)} must be a JSON object.")
                continue
            for key, entry in data.items():
                if not isinstance(entry, dict) or not isinstance(entry.get("message"), str) or not entry["message"].strip():
                    errors.append(f"Locale {ldir.name} key '{key}' must have a non-empty 'message' string.")
            locale_catalogs[ldir.name] = data

        if len(locale_catalogs) >= 2:
            all_keys = set()
            for cat in locale_catalogs.values():
                all_keys.update(cat.keys())
            for lname, cat in locale_catalogs.items():
                missing = sorted(all_keys - set(cat.keys()))
                if missing:
                    errors.append(f"Locale '{lname}' is missing keys present in other locales: {missing}")

    # 2. Cargar y validar manifest.json
    manifest_path = ROOT / "manifest.json"
    if not manifest_path.is_file():
        errors.append("Missing manifest.json")
        manifest = None
    else:
        try:
            manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        except json.JSONDecodeError as exc:
            errors.append(f"Invalid JSON in manifest.json: {exc}")
            manifest = None

    if isinstance(manifest, dict):
        if manifest.get("manifest_version") != 3:
            errors.append(f"manifest_version must be 3, got {manifest.get('manifest_version')!r}")
        default_locale = manifest.get("default_locale")
        if not default_locale or default_locale not in locale_catalogs:
            errors.append(f"manifest.json default_locale {default_locale!r} not found in _locales/")

        for rel_asset in [
            manifest.get("background", {}).get("service_worker"),
            manifest.get("side_panel", {}).get("default_path"),
            *manifest.get("icons", {}).values(),
            *manifest.get("action", {}).get("default_icon", {}).values(),
        ]:
            if rel_asset and not (ROOT / rel_asset).is_file():
                errors.append(f"Manifest references missing file: {rel_asset}")

        for token in collect_msg_tokens(manifest):
            for lname, cat in locale_catalogs.items():
                if token not in cat:
                    errors.append(f"Manifest token '__MSG_{token}__' missing from _locales/{lname}/messages.json")

    # 3. Analizar y validar sidepanel.html
    html_path = ROOT / "sidepanel.html"
    if not html_path.is_file():
        errors.append("Missing sidepanel.html")
    else:
        parser = SidepanelHTMLParser()
        parser.feed(html_path.read_text(encoding="utf-8"))
        parser.close()

        if parser.inline_event_attrs:
            errors.append(f"MV3 CSP violation: inline event attributes found: {parser.inline_event_attrs}")
        if parser.javascript_urls:
            errors.append(f"MV3 CSP violation: javascript: URLs found: {parser.javascript_urls}")

        script_srcs = []
        for idx, s in enumerate(parser.scripts):
            src = s["src"]
            body = s["body"]
            if not src:
                errors.append(f"MV3 CSP violation: inline <script> without src at index {idx}")
                continue
            if body:
                errors.append(f"MV3 CSP violation: <script src='{src}'> has non-empty inline body")
            if re.match(r"^[a-zA-Z]+://", src) or src.startswith("//"):
                errors.append(f"MV3 CSP violation: external script URL not allowed: {src}")
            elif not (ROOT / src).is_file():
                errors.append(f"sidepanel.html references missing script: {src}")
            script_srcs.append(src)

        expected_order = ["stats.js", "cases.js", "app.js"]
        positions = [script_srcs.index(s) if s in script_srcs else -1 for s in expected_order]
        if any(p == -1 for p in positions) or positions != sorted(positions):
            errors.append(
                f"sidepanel.html script load order must include {expected_order} in order; found {script_srcs}"
            )

        for key in parser.i18n_keys:
            for lname, cat in locale_catalogs.items():
                if key not in cat:
                    errors.append(f"sidepanel.html data-i18n='{key}' missing from _locales/{lname}/messages.json")

        for key in parser.i18n_placeholder_keys:
            for lname, cat in locale_catalogs.items():
                if key not in cat:
                    errors.append(
                        f"sidepanel.html data-i18n-placeholder='{key}' missing from _locales/{lname}/messages.json"
                    )

        required_ids = {
            "panel-summary",
            "panel-csv",
            "panel-cases",
            "cell-a",
            "cell-b",
            "cell-c",
            "cell-d",
            "btn-calc-summary",
            "csv-file",
            "paste-area",
            "btn-calc-csv",
            "example-select",
            "example-preview",
            "example-meta-badge",
            "example-preview-desc",
            "example-preview-table",
            "btn-load-example",
            "btn-export-json-panel",
            "case-json-file",
            "case-json-input",
            "btn-import-json",
            "case-import-error",
            "error-box",
            "results",
            "interpretation-box",
            "interp-case-header",
            "interp-summary",
            "interp-rr",
            "interp-or",
            "interp-significance",
            "interp-caveats",
            "btn-copy",
            "btn-export-json",
            "export-error-msg",
        }
        missing_ids = sorted(required_ids - parser.ids)
        if missing_ids:
            errors.append(f"sidepanel.html missing required element IDs: {missing_ids}")

    # 4. Verificación básica de seguridad CSP en JS (sin eval / new Function / innerHTML en app.js y cases.js)
    for js_name in ("stats.js", "cases.js", "app.js"):
        js_path = ROOT / js_name
        if not js_path.is_file():
            errors.append(f"Missing JS module: {js_name}")
            continue
        content = js_path.read_text(encoding="utf-8")
        if re.search(r"\beval\s*\(", content) or re.search(r"\bnew\s+Function\s*\(", content):
            errors.append(f"MV3 CSP violation: dynamic code evaluation found in {js_name}")
        if js_name in ("cases.js", "app.js") and ".innerHTML" in content:
            errors.append(f"XSS policy violation: .innerHTML usage found in {js_name}")

    if errors:
        print("Repository verification FAILED:", file=sys.stderr)
        for err in errors:
            print(f"  - {err}", file=sys.stderr)
        sys.exit(1)

    print(
        f"Repository verification PASSED "
        f"(locales={sorted(locale_catalogs.keys())}, "
        f"keys={len(next(iter(locale_catalogs.values()))) if locale_catalogs else 0}, "
        f"scripts={script_srcs})."
    )


if __name__ == "__main__":
    main()
