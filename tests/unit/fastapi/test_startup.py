"""
Unit tests for the initialization of the data directory at application startup.

@testCovers fastapi_app/lib/core/startup.py
@testCovers fastapi_app/lib/utils/data_utils.py
"""

import json
import logging
import multiprocessing
import os
import tempfile
import threading
import unittest
from multiprocessing.queues import Queue
from multiprocessing.synchronize import Barrier
from pathlib import Path
from unittest.mock import patch

from fastapi_app.lib.utils.data_utils import save_json_file

WORKERS = 4
ROUNDS = 5


def _worker(data_roots: list[str], barrier: Barrier, results: Queue) -> None:
    """Initialize the data directories like a worker of the production server, in step with the other workers."""
    logging.disable(logging.CRITICAL)
    from fastapi_app.config import Settings, get_settings
    from fastapi_app.lib.core.startup import initialize_data

    for data_root in data_roots:
        os.environ["DATA_ROOT"] = data_root
        os.environ.pop("FASTAPI_APPLICATION_MODE", None)
        get_settings.cache_clear()
        barrier.wait(60)
        try:
            state = initialize_data(Settings())
            results.put((data_root, None, state.build_message_index))
        except Exception as e:
            results.put((data_root, f"{type(e).__name__}: {e}", False))


class TestConcurrentStartup(unittest.TestCase):
    """The production server starts several workers at once on the same data directory."""

    def test_workers_initialize_an_empty_data_directory(self) -> None:
        context = multiprocessing.get_context("spawn")
        with tempfile.TemporaryDirectory() as tmp:
            data_roots = [str(Path(tmp) / str(i)) for i in range(ROUNDS)]
            barrier, results = context.Barrier(WORKERS), context.Queue()
            processes = [context.Process(target=_worker, args=(data_roots, barrier, results)) for _ in range(WORKERS)]
            for process in processes:
                process.start()
            try:
                outcomes = [results.get(timeout=60) for _ in range(WORKERS * ROUNDS)]
            finally:
                for process in processes:
                    process.join(10)
                    if process.is_alive():
                        process.terminate()

            self.assertEqual([error for _, error, _ in outcomes if error], [])
            for data_root in data_roots:
                builders = [root for root, _, builds in outcomes if root == data_root and builds]
                self.assertEqual(len(builders), 1, "exactly one worker builds the message index")
                json.loads((Path(data_root) / "db" / "projects.json").read_text())


class TestSaveJsonFile(unittest.TestCase):
    def setUp(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / "projects.json"

    def test_readers_never_see_a_partial_file(self) -> None:
        data = [{"id": str(i)} for i in range(200)]
        save_json_file(self.path, data)
        stop = threading.Event()

        def write() -> None:
            while not stop.is_set():
                save_json_file(self.path, data)

        writer = threading.Thread(target=write)
        writer.start()
        try:
            for _ in range(500):
                self.assertEqual(json.loads(self.path.read_text()), data)
        finally:
            stop.set()
            writer.join()

    def test_keeps_the_permissions(self) -> None:
        self.path.write_text("[]")
        self.path.chmod(0o640)
        save_json_file(self.path, [1])
        self.assertEqual(self.path.stat().st_mode & 0o777, 0o640)

    def test_a_failed_write_keeps_the_old_file(self) -> None:
        save_json_file(self.path, [1])
        with patch("fastapi_app.lib.utils.data_utils.os.replace", side_effect=OSError("disk full")):
            with self.assertRaises(OSError):
                save_json_file(self.path, [2])
        self.assertEqual(json.loads(self.path.read_text()), [1])
        self.assertEqual(list(self.path.parent.iterdir()), [self.path])


if __name__ == "__main__":
    unittest.main()
