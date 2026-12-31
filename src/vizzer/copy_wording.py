"""Catalog forms, printf arguments and the lifetime of a wording decision."""
from __future__ import annotations

import hashlib
import json
import re

from .copy_inventory import CopyInventoryError


def _plural_forms(language: str) -> tuple[str, ...]:
    code = language.partition("-")[0].lower()
    if code in {"ja", "zh", "ko", "th", "vi", "id", "ms"}:
        return ("other",)
    if code in {"ru", "uk", "pl", "cs", "sk", "lt"}:
        return ("one", "few", "many", "other")
    if code == "ar":
        return ("zero", "one", "two", "few", "many", "other")
    return ("one", "other")


def app_forms(entry: dict, language: str) -> dict[str, str]:
    value = entry["languages"].get(language)
    if not value:
        return {}
    if "forms" not in value:
        return {"": value["text"]}
    return {name: form["text"] for name, form in value["forms"].items()}


def _forms(entry: dict, source: str, language: str) -> dict[str, str | None]:
    app = app_forms(entry, language)
    if language == source:
        return app
    result = {}
    for name in entry.get("variants", [""]):
        prefix, _, suffix = name.rpartition(".")
        if suffix in _plural_forms("ar") and name not in entry.get("deviceForms", ()):
            for form in _plural_forms(language):
                result[f"{prefix}.{form}" if prefix else form] = None
        else:
            result[name] = None
    for name, text in app.items():
        # A plain translation is shown for every number, which is what "other" means.
        other = f"{name}.other" if name else "other"
        result[other if other in result and other not in entry.get("deviceForms", ()) else name] = text
    # Where the translation has its own forms, there is no plain text to review.
    return {name: text for name, text in result.items() if text is not None or not any(
        form != name and form.startswith(f"{name}." if name else "") for form in app)}


def digest(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def _basis(forms: dict) -> str:
    return digest(json.dumps(forms, sort_keys=True, separators=(",", ":")))


def _review(app: str | None, event: dict | None, basis: str, source: bool) -> dict:
    result = {"state": "unreviewed" if app is not None else "missing", "text": app or "",
              "inApp": app or "", "by": "", "reason": "", "waiting": False, "reopened": ""}
    if not event:
        return result
    action, text = event["action"], event["text"]
    if action == "return":
        return dict(result, state="sent back", text=text, by=event["by"], reason=event["reason"])

    app_hash = digest(app) if app is not None else None
    approved = action == "approve"
    # Landing an approved source changes its own basis, but preserves exactly
    # the effective source against which translations were reviewed.
    landed = approved and app == text
    changed = ""
    if not source and event["basis"] != basis:
        changed = "The English"
    elif not landed and (app_hash != event["was"] or (source and event["basis"] != basis)):
        changed = "The text in the app" if source else "The translation in the app"
    if changed:
        verb = "approved" if approved else "proposed"
        result["reopened"] = f"{changed} changed after this was {verb}."
        if approved and (app == text or digest(text) == event["was"]):
            return result
    if approved and not changed:
        return dict(result, state="approved", text=text, by=event["by"], waiting=not landed)
    return dict(result, state="proposed", text=text, by=event["by"])


def effective_source(review: dict) -> dict[str, str]:
    return {form: item["text"] if item["waiting"] else item["inApp"]
            for form, item in review.items()}


def fold_review(entry: dict, source: str, languages: list[str], events: dict, field_ids: dict,
                *, for_write: bool = False) -> tuple[dict, str]:
    review = {}
    ids = []
    english = {}
    english_basis = ""
    for language in [source, *languages]:
        forms = review[language] = {}
        for form, app in _forms(entry, source, language).items():
            event = events.get((language, form))
            if event:
                ids.append((language, form, event["id"]))
            basis = digest(app) if language == source and event else english_basis
            forms[form] = _review(app, event, basis, language == source)
        if language == source and (events or for_write):
            english = effective_source(forms)
            english_basis = _basis(english)
    entry["review"] = review
    version = [source, entry["kind"], entry["category"], entry["owner"], entry["rule"],
               entry["languages"], entry["sources"], entry["note"], field_ids, ids]
    entry["version"] = digest(json.dumps(version, sort_keys=True, separators=(",", ":")))[:16]
    return english, english_basis


# Capture the length with the type. Positions name arguments, not occurrences.
_SPECIFIER = re.compile(
    r"%(?:(?P<position>[1-9][0-9]*)\$)?"
    r"(?:(?P<named>#@[\w.-]+@)|"
    r"[-+ #0']*(?P<width>\*(?:[1-9][0-9]*\$)?|[1-9][0-9]*)?"
    r"(?:\.(?P<precision>\*(?:[1-9][0-9]*\$)?|[0-9]*))?"
    r"(?P<type>(?:hh|ll|[hljztLq])?[@diuoxXfFeEgGaAcCsSpnDUO]))"
)


def _arguments(text: str, *, formatted: bool = False) -> tuple[dict, bool]:
    arguments = {}
    index = 0
    next_position = 1
    escaped = False
    while True:
        index = text.find("%", index)
        if index < 0:
            return arguments, bool(arguments) or escaped
        if text.startswith("%%", index):
            escaped = True
            index += 2
            continue
        match = _SPECIFIER.match(text, index)
        # In "4% to" even the whole word matches a conversion. Allow a gap
        # before the percent sign, but keep a real space flag in "Count: % d".
        if not match or (re.fullmatch(r"% +[A-Za-z]+", match[0]) and (
                text[:index].rstrip()[-1:].isdigit() or text[match.end():match.end() + 1].isalpha())):
            if formatted:
                raise CopyInventoryError("Use %% for a literal % in a format string.")
            index += 1
            continue
        index = match.end()
        values = [(size[1:].rstrip("$"), "d") for size in (match["width"], match["precision"])
                  if size and size.startswith("*")]
        values.append((match["position"], match["named"] or match["type"]))
        for position, kind in values:
            if not position:
                position = str(next_position)
                next_position += 1
            arguments[position, kind] = match[0]


def _check_arguments(original: str, text: str, optional: bool) -> None:
    required, formatted = _arguments(original)
    actual, _ = _arguments(text, formatted=formatted)
    differences = []
    for label, values, other in (("missing", required, actual), ("unexpected", actual, required)):
        if optional and label == "missing":
            continue
        for (position, kind), spec in values.items():
            if (position, kind) not in other:
                differences.append(f"{label} {spec} for value {position}")
    if differences:
        raise CopyInventoryError("Placeholder mismatch: " + ", ".join(differences) + ".")


def wording(entry: dict, source: str, language: str, form: str, action: str, text: str,
            original: dict, english_basis: str) -> dict:
    """Bind the decision to the same snapshot the reviewer saw."""
    app = entry["review"][language][form]["inApp"]
    prefix, _, suffix = form.rpartition(".")
    fallback = f"{prefix}.other" if prefix else "other"
    reference = app if language == source else original.get(form, original.get(fallback, entry["text"]))
    if action != "return":
        optional = suffix in _plural_forms("ar")[:-1] and form not in entry.get("deviceForms", ())
        _check_arguments(reference, text, optional)
    return {"language": language, "form": form, "text": text, "was": digest(app) if app else None,
            "basis": digest(app) if language == source else english_basis}
