#!/usr/bin/env python3
"""
Add the missing revision hash to the last change of every frozen TEI version (#207).

Introduced in the release after 0.100.0, which verifies version histories with the revision hash
chain. Files saved before the hash chain (0.9x releases) have no hash in their changes, so their
history cannot be verified. A frozen version (a version was copied from it) cannot be edited, so
its current text is the text its descendants were copied from: the script stamps its last change
with the hash of that text. Every version also gets the hashes of its parent's changes in its own
copies of them. Leaves are not stamped; they get a hash with their next revision. Older changes
stay without a hash.

Stamping changes the file content; the modification time shown in the app (`updated_at`) is kept.
The script can be run more than once. Run it after the server has started once with this release
(database migration 016).

Usage:
    uv run python bin/migrations/stamp-frozen-revision-hashes.py [--dry-run]

Options:
    --dry-run    List the files that would be changed without changing them
"""

import argparse
import logging
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent.parent))

from fastapi_app.config import get_settings  # noqa: E402
from fastapi_app.lib.core.dependencies import get_db, get_file_storage  # noqa: E402
from fastapi_app.lib.repository.file_repository import FileRepository  # noqa: E402
from fastapi_app.lib.services.revision_verification import stamp_frozen_versions  # noqa: E402


def main() -> int:
    parser = argparse.ArgumentParser(description="Add the missing revision hash to the last change of every frozen TEI version")
    parser.add_argument("--dry-run", action="store_true", help="List the files that would be changed without changing them")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(message)s")

    print(f"Database: {get_settings().db_dir / 'metadata.db'}")
    print(f"Mode: {'DRY RUN' if args.dry_run else 'LIVE (will change files)'}")
    result = stamp_frozen_versions(FileRepository(get_db()), get_file_storage(), dry_run=args.dry_run, logger=logging.getLogger("stamp"))

    verb = "Would stamp" if args.dry_run else "Stamped"
    print(f"{verb} {len(result.stamped)} file(s)")
    if result.skipped:
        print(f"Skipped {len(result.skipped)} file(s) missing from storage: {', '.join(result.skipped)}")
    if result.broken_links:
        print(f"{len(result.broken_links)} version(s) do not continue the history of their parent (edited after the copy):")
        for stable_id in result.broken_links:
            print(f"  {stable_id}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
