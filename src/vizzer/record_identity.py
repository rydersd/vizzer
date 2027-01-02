"""Shared build record identity checks."""
import re

TARGET = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,39}")
# The id under which recorded test results offer a review row. It never did the steps of the row.
TEST_RUN = "test-run"
OID = re.compile(r"[0-9a-f]{40}")


def target_name(target):
    if not isinstance(target, str) or not TARGET.fullmatch(target):
        raise ValueError("target must be a short name (letters, numbers, dots, underscores or hyphens)")
    return target


def tested_commit(root, commit):
    from .checks import _git
    if not isinstance(commit, str) or not commit or "\0" in commit:
        raise ValueError("commit must name a Git commit")
    commit = _git(root, "rev-parse", "--verify", "--end-of-options", f"{commit}^{{commit}}")
    if not OID.fullmatch(commit):
        raise ValueError("project does not have the tested commit")
    return commit
