"""Shared field and identity helpers for authored test-review packets."""
from __future__ import annotations

import hashlib
import json
import re


PACKET_FINGERPRINT_LABELS = (
    "Proposal ID", "Story", "Test Risk", "Goal", "Selectors", "Bounds",
    "Evidence", "Defect", "Challenge", "Opportunity", "Source boundary",
    "Falsifiers", "Environment", "Executor",
)
PACKET_CANONICAL_LABELS = (*PACKET_FINGERPRINT_LABELS, "State", "Outcome", "Phase", "Elapsed")


def packet_field(body: str, label: str, default: str = "") -> str:
    """Return one packet field without interpreting its value."""
    match = re.search(
        rf"(?:^|\n){re.escape(label)}:[ \t]*([^\r\n]+)", body, flags=re.IGNORECASE,
    )
    return match.group(1).strip() if match else default


def packet_fingerprint(body: str) -> str:
    """Return the stable hash of the packet's reviewed fields."""
    fields = {label: packet_field(body, label) for label in PACKET_FINGERPRINT_LABELS}
    return hashlib.sha256(json.dumps(
        fields, ensure_ascii=False, sort_keys=True, separators=(",", ":"),
    ).encode("utf-8")).hexdigest()
