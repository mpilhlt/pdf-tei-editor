"""
Verification of the revision hash chain of TEI versions (#207).

The hashes are cached in `metadata.db` (`files.revision_hashes`, `files.text_hash`,
`files.frozen_text_hash`, written by `FileRepository`), so that the state of every version can
be derived without reading files. See
docs/history/2026-12/2026-12-17-revision-hash-verification.md.
"""

import logging
from collections import defaultdict
from dataclasses import dataclass, field
from typing import Iterable, Optional

from ..models import FileMetadata
from ..repository.file_repository import FileRepository
from ..storage.file_storage import FileStorage
from ..utils.revision_hash import VerificationState, compute_hash_columns, link_is_broken, stamp_revision_hashes, verify_version

PROBLEM_STATES: frozenset[VerificationState] = frozenset({"broken_link", "altered"})
"""States that the maintenance report lists and the UI marks as a warning."""


def verification_states(files: Iterable[FileMetadata]) -> dict[str, VerificationState]:
    """
    Derive the verification state of TEI versions from their cached hash columns.

    The parent of a version is looked up among the given files, and a version is frozen if one
    of the given (non-deleted) files was copied from it. Pass all versions of a document, or all
    files, so that parents and children are included.

    Args:
        files: Files, of which only the non-deleted TEI files are verified

    Returns:
        State by stable_id
    """
    tei_files = [f for f in files if f.file_type == 'tei' and not f.deleted]
    by_id = {f.stable_id: f for f in tei_files}
    frozen = {f.parent_stable_id for f in tei_files if f.parent_stable_id}
    states: dict[str, VerificationState] = {}
    for f in tei_files:
        parent = by_id.get(f.parent_stable_id) if f.parent_stable_id else None
        states[f.stable_id] = verify_version(
            f.revision_hashes,
            f.text_hash,
            parent.revision_hashes if parent and parent.revision_hashes is not None else None,
            f.frozen_text_hash,
            f.stable_id in frozen,
        )
    return states


def check_new_version(parent: Optional[FileMetadata], parent_was_frozen: bool, created: FileMetadata) -> list[str]:
    """
    Check a version that has just been copied from another version.

    The result is only a warning: the version is created anyway.

    Args:
        parent: The version it was copied from, as it was before the copy, or None
        parent_was_frozen: Whether the parent was already frozen before the copy
        created: The new version, with its hash columns

    Returns:
        Warning messages, empty if the history is consistent or cannot be checked
    """
    if parent is None:
        return []
    warnings: list[str] = []
    name = parent.label or parent.stable_id
    if (
        parent_was_frozen
        and parent.frozen_text_hash is not None
        and parent.text_hash is not None
        and parent.text_hash != parent.frozen_text_hash
    ):
        warnings.append(f'The text of "{name}" has changed since it was superseded by a newer version. The change was not made in the editor.')
    if parent.revision_hashes and created.revision_hashes is not None and link_is_broken(created.revision_hashes, parent.revision_hashes):
        warnings.append(f'The new version does not continue the revision history of "{name}".')
    return warnings


@dataclass
class VersionProblem:
    """A version whose history does not verify."""

    stable_id: str
    doc_id: str
    label: Optional[str]
    state: VerificationState


def find_problems(file_repo: FileRepository) -> list[VersionProblem]:
    """
    List the versions with a broken parent link or a frozen text that has changed.

    Args:
        file_repo: File repository

    Returns:
        The problems, sorted by document and stable_id
    """
    files = file_repo.get_all_files()
    by_id = {f.stable_id: f for f in files}
    problems = [
        VersionProblem(stable_id, by_id[stable_id].doc_id, by_id[stable_id].label, state)
        for stable_id, state in verification_states(files).items()
        if state in PROBLEM_STATES
    ]
    return sorted(problems, key=lambda p: (p.doc_id, p.stable_id))


def find_stale_hash_columns(file_repo: FileRepository, fix: bool = False) -> list[str]:
    """
    Recompute the hash columns of all TEI files from the stored content and compare them with
    the cache. A stale entry means that a write path bypassed `FileRepository`.

    Args:
        file_repo: File repository
        fix: Rewrite the stale entries. Without it, the database is not changed

    Returns:
        stable_ids of the files whose cached columns were stale
    """
    import json

    stale: list[str] = []
    for f in file_repo.get_all_files():
        if f.file_type != 'tei':
            continue
        if fix:
            if file_repo.refresh_hash_columns(f.stable_id):
                stale.append(f.stable_id)
            continue
        columns = file_repo.hash_columns(f.id)
        current = json.dumps(f.revision_hashes) if f.revision_hashes is not None else None
        if columns['revision_hashes'] != current or columns['text_hash'] != f.text_hash:
            stale.append(f.stable_id)
    return stale


@dataclass
class StampResult:
    """Result of `stamp_frozen_versions()`."""

    stamped: list[str] = field(default_factory=list)
    """stable_ids of the files whose content was changed (or would be, in a dry run)."""
    broken_links: list[str] = field(default_factory=list)
    """stable_ids of the versions whose parent link does not verify after stamping."""
    skipped: list[str] = field(default_factory=list)
    """stable_ids of the files that could not be read."""


def _lineage_order(files: list[FileMetadata]) -> list[FileMetadata]:
    """Order files so that every parent comes before the files copied from it."""
    by_id = {f.stable_id: f for f in files}
    children: dict[str, list[FileMetadata]] = defaultdict(list)
    roots: list[FileMetadata] = []
    for f in files:
        if f.parent_stable_id and f.parent_stable_id in by_id and f.parent_stable_id != f.stable_id:
            children[f.parent_stable_id].append(f)
        else:
            roots.append(f)
    order: list[FileMetadata] = []
    seen: set[str] = set()
    queue = list(roots)
    while queue:
        current = queue.pop(0)
        if current.stable_id in seen:
            continue
        seen.add(current.stable_id)
        order.append(current)
        queue.extend(children.get(current.stable_id, []))
    # Files in a parent cycle are not reachable from a root
    order.extend(f for f in files if f.stable_id not in seen)
    return order


def stamp_frozen_versions(
    file_repo: FileRepository,
    file_storage: FileStorage,
    dry_run: bool = False,
    logger: Optional[logging.Logger] = None,
) -> StampResult:
    """
    Add the missing revision hash to the last change of every frozen version (one-off data
    migration for files from before the hash chain).

    A frozen version cannot be edited, so its current text is the text its descendants were
    copied from. Leaves are not stamped, since their text may have changed after their last
    revision; they get a hash with their next revision. Versions are processed from the root of
    each lineage to its leaves, and every version copies the hashes of its parent's changes into
    its own copies of them, so that the parent link check works on legacy lineages. Older changes
    stay without a hash.

    Stamping changes the file content. `updated_at` is kept (`FileRepository.rewrite_tei_content()`).
    The function is idempotent.

    Args:
        file_repo: File repository
        file_storage: File storage
        dry_run: Only report what would change
        logger: Logger for progress messages

    Returns:
        What was stamped, and the versions whose parent link does not verify afterwards
    """
    log = logger or logging.getLogger(__name__)
    result = StampResult()
    files = [f for f in file_repo.get_all_files() if f.file_type == 'tei']
    frozen = {f.parent_stable_id for f in files if f.parent_stable_id}
    contents: dict[str, str] = {}

    for f in _lineage_order(files):
        raw = file_storage.read_file(f.id, 'tei')
        if raw is None:
            result.skipped.append(f.stable_id)
            continue
        xml = raw.decode('utf-8')
        parent_xml = contents.get(f.parent_stable_id) if f.parent_stable_id else None
        stamped = stamp_revision_hashes(xml, parent_xml, stamp_last=f.stable_id in frozen)
        contents[f.stable_id] = stamped
        if stamped == xml:
            continue
        result.stamped.append(f.stable_id)
        if dry_run:
            log.info(f"Would stamp {f.stable_id} ({f.label or f.filename})")
            continue
        content = stamped.encode('utf-8')
        new_hash, _ = file_storage.save_file(content, 'tei', increment_ref=False)
        file_repo.rewrite_tei_content(f.stable_id, new_hash, len(content))
        log.info(f"Stamped {f.stable_id} ({f.label or f.filename})")

    hashes = {stable_id: compute_hash_columns(xml)[0] for stable_id, xml in contents.items()}
    result.broken_links = [
        f.stable_id for f in files
        if f.parent_stable_id in hashes and f.stable_id in hashes and link_is_broken(hashes[f.stable_id], hashes[f.parent_stable_id])
    ]
    return result
