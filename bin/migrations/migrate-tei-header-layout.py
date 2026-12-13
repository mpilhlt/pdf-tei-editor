#!/usr/bin/env python3
"""
Convert the headers of stored TEI documents to the current layout (introduced in the release after 0.99.0).

For each TEI file in the database, ``migrate_tei_header()`` in
``fastapi_app/lib/utils/tei_header_migration.py``:
- moves the document identifier from ``editionStmt/edition/idno[@type="fileref"]`` (or the
  file's doc_id) to ``fileDesc/@xml:id`` and the version label from ``editionStmt/edition/title``
  to ``revisionDesc``, and removes ``editionStmt``
- moves bibliographic data from ``titleStmt/author`` and ``publicationStmt`` into
  ``sourceDesc/biblStruct`` and removes ``sourceDesc/bibl``
- records the conversion as a ``revisionDesc/change``

Legacy ``$XX$`` encodings in doc ids are normalized first.

Usage:
    uv run python bin/migrations/migrate-tei-header-layout.py [--dry-run] [--limit N]

Options:
    --dry-run    Show what would be changed without saving
    --limit N    Process only N TEI files (for testing)
"""

import re
import sys
import argparse
import logging
from pathlib import Path

# Add project root to path
project_root = Path(__file__).parent.parent.parent
sys.path.insert(0, str(project_root))

from lxml import etree

from fastapi_app.config import get_settings
from fastapi_app.lib.core.database import DatabaseManager
from fastapi_app.lib.repository.file_repository import FileRepository
from fastapi_app.lib.models.models import FileUpdate
from fastapi_app.lib.storage.file_storage import FileStorage
from fastapi_app.lib.utils.tei_header_migration import migrate_tei_content
from fastapi_app.lib.utils.tei_utils import extract_tei_metadata
from fastapi_app.lib.utils.xml_utils import parse_untrusted_xml
from fastapi_app.lib.utils.doi_utils import normalize_legacy_encoding

_LEGACY_ENCODING_RE = re.compile(r'\$([0-9A-Fa-f]{2})\$')


def run_migration(dry_run: bool = False, limit: int | None = None) -> None:
    logger = logging.getLogger(__name__)
    settings = get_settings()

    metadata_db_path = settings.db_dir / "metadata.db"
    db_manager = DatabaseManager(metadata_db_path)
    file_repo = FileRepository(db_manager)
    storage_root = settings.data_root / "files"
    file_storage = FileStorage(storage_root, db_manager, logger)

    # Pass 1: normalize legacy $XX$ doc_ids for non-TEI files (e.g. PDFs)
    non_tei_files = [f for f in file_repo.list_files() if f.file_type != "tei"]
    doc_id_renames: dict[str, int] = {"updated": 0}
    for file_meta in non_tei_files:
        if not file_meta.doc_id or _LEGACY_ENCODING_RE.search(file_meta.doc_id) is None:
            continue
        new_doc_id = normalize_legacy_encoding(file_meta.doc_id)
        logger.info("Normalizing doc_id for %s file %s: %s → %s",
                    file_meta.file_type, file_meta.stable_id, file_meta.doc_id, new_doc_id)
        if not dry_run:
            try:
                file_repo.update_file(file_meta.id, FileUpdate(doc_id=new_doc_id))
            except Exception as e:
                logger.error("Failed to update doc_id for %s: %s", file_meta.stable_id, e)
                continue
        doc_id_renames["updated"] += 1

    tei_files = file_repo.list_files(file_type="tei")
    if limit:
        tei_files = tei_files[:limit]

    stats: dict[str, int] = {"updated": 0, "already_migrated": 0, "errors": 0}

    for file_meta in tei_files:
        label = f"{file_meta.doc_id} (stable_id={file_meta.stable_id})"

        xml_bytes = file_storage.read_file(file_meta.id, "tei")
        if xml_bytes is None:
            logger.warning("Could not read TEI file: %s", label)
            stats["errors"] += 1
            continue

        doc_id = file_meta.doc_id or ""
        normalized_doc_id = normalize_legacy_encoding(doc_id) if doc_id else doc_id
        new_doc_id = normalized_doc_id if normalized_doc_id != doc_id else None
        try:
            migrated_bytes = migrate_tei_content(xml_bytes, normalized_doc_id or None)
            status = "updated" if migrated_bytes is not None or new_doc_id else "already_migrated"
        except etree.XMLSyntaxError as e:
            migrated_bytes, status = None, f"error:{e}"
        if status == "updated" and migrated_bytes is None:
            migrated_bytes = xml_bytes

        if status == "already_migrated":
            logger.debug("Already migrated: %s", label)
            stats["already_migrated"] += 1

        elif status == "updated":
            if new_doc_id:
                logger.info("Migrating (doc_id re-encoded: %s → %s): %s", file_meta.doc_id, new_doc_id, label)
            else:
                logger.info("Migrating: %s", label)
            if not dry_run and migrated_bytes is not None:
                new_hash, _ = file_storage.save_file(migrated_bytes, "tei", increment_ref=False)
                tei_metadata = extract_tei_metadata(parse_untrusted_xml(migrated_bytes))
                db_update = FileUpdate(
                    file_size=len(migrated_bytes),
                    last_revision=tei_metadata.get("last_revision"),
                    label=tei_metadata.get("edition_title") or file_meta.label,
                )
                if new_hash != file_meta.id:
                    db_update.id = new_hash
                if new_doc_id:
                    db_update.doc_id = new_doc_id
                try:
                    file_repo.update_file(file_meta.id, db_update, stable_id=file_meta.stable_id)
                except Exception as e:
                    logger.error("Failed to update DB record for %s: %s", label, e)
                    stats["errors"] += 1
                    continue
            stats["updated"] += 1

        else:  # error:...
            logger.error("Error (%s): %s", status, label)
            stats["errors"] += 1

    print("=" * 60)
    if dry_run:
        print("DRY RUN — no files written")
    print(f"Non-TEI doc_id re-encoded : {doc_id_renames['updated']}")
    print(f"TEI files processed       : {len(tei_files)}")
    print(f"  Updated                 : {stats['updated']}")
    print(f"  Already migrated        : {stats['already_migrated']}")
    print(f"  Errors                  : {stats['errors']}")


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Convert the headers of stored TEI documents to the current layout"
    )
    parser.add_argument("--dry-run", action="store_true",
                        help="Show what would be changed without saving")
    parser.add_argument("--limit", type=int,
                        help="Process only N TEI files (for testing)")
    parser.add_argument("-v", "--verbose", action="store_true",
                        help="Enable verbose logging")
    args = parser.parse_args()

    logging.basicConfig(
        level=logging.DEBUG if args.verbose else logging.INFO,
        format="%(levelname)s: %(message)s"
    )

    run_migration(dry_run=args.dry_run, limit=args.limit)


if __name__ == "__main__":
    main()
