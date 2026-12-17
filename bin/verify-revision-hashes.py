#!/usr/bin/env python3
"""
Report TEI versions whose revision history does not verify (#207).

Lists every version with a broken parent link (it does not continue the revision hash chain of
the version it was copied from) or a frozen version whose text changed after it was frozen
(changed outside the editor: sync, import, manual edit, restore). The report is read from the
hash columns cached in metadata.db. Nothing is repaired, and TEI files are never changed.

Usage:
    uv run python bin/verify-revision-hashes.py [--recompute] [--fix-cache]

Options:
    --recompute    Also recompute the cached hash columns from the stored files and list the
                   files whose cache is stale (a write path that bypassed FileRepository)
    --fix-cache    Like --recompute, and rewrite the stale cache entries before the report
"""

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from fastapi_app.config import get_settings  # noqa: E402
from fastapi_app.lib.core.dependencies import get_db  # noqa: E402
from fastapi_app.lib.repository.file_repository import FileRepository  # noqa: E402
from fastapi_app.lib.services.revision_verification import find_problems, find_stale_hash_columns  # noqa: E402

STATE_TEXT = {
    "broken_link": "does not continue the revision history of the version it was copied from",
    "altered": "frozen, but its text changed after it was frozen",
}


def main() -> int:
    parser = argparse.ArgumentParser(description="Report TEI versions whose revision history does not verify")
    parser.add_argument("--recompute", action="store_true", help="Recompute the cached hash columns and list stale entries")
    parser.add_argument("--fix-cache", action="store_true", help="Rewrite stale cache entries (implies --recompute)")
    args = parser.parse_args()

    file_repo = FileRepository(get_db())
    print(f"Database: {get_settings().db_dir / 'metadata.db'}")

    stale: list[str] = []
    if args.recompute or args.fix_cache:
        stale = find_stale_hash_columns(file_repo, fix=args.fix_cache)
        verb = "Rewrote" if args.fix_cache else "Stale"
        print(f"{verb} hash columns of {len(stale)} file(s)")
        for stable_id in stale:
            print(f"  {stable_id}")

    problems = find_problems(file_repo)
    print(f"{len(problems)} version(s) with problems")
    current_doc = None
    for problem in problems:
        if problem.doc_id != current_doc:
            current_doc = problem.doc_id
            print(f"\n{current_doc}")
        print(f"  {problem.stable_id} {problem.label or ''}: {STATE_TEXT.get(problem.state, problem.state)}")
    stale_left = bool(stale) and not args.fix_cache
    return 1 if problems or stale_left else 0


if __name__ == "__main__":
    sys.exit(main())
