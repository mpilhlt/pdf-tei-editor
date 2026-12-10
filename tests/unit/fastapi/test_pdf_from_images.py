"""
PDFs from images (`fastapi_app/lib/pdf_from_images`): the builder (lossless embedding, rotation,
page labels, metadata), ZIP uploads, the margin stamp of printed copies, and the route and job
`POST /api/v1/files/from-images` (type `files.from-images`) and `GET /api/v1/files/{id}/print`.

@testCovers fastapi_app/lib/pdf_from_images/builder.py
@testCovers fastapi_app/lib/pdf_from_images/archive.py
@testCovers fastapi_app/lib/pdf_from_images/stamp.py
@testCovers fastapi_app/lib/pdf_from_images/service.py
@testCovers fastapi_app/routers/files_from_images.py
@testCovers bin/upload-images.py
"""

import io
import json
import shutil
import tempfile
import time
import unittest
import zipfile
from pathlib import Path

import pikepdf
import pypdfium2
from PIL import Image

from fastapi_app.lib.pdf_from_images.archive import Limits, expand_zip
from fastapi_app.lib.pdf_from_images.builder import (
    PTE_XMP_NAMESPACE,
    ImageError,
    ImagePage,
    PageImage,
    read_page_images,
    build_pdf,
    natural_key,
    scheme_labels,
)
from fastapi_app.lib.pdf_from_images.stamp import stamp_pdf


def _save(directory: Path, name: str, image: Image.Image, **kwargs) -> Path:
    path = directory / name
    image.save(path, **kwargs)
    return path


def _page_text(pdf: bytes, index: int) -> str:
    doc = pypdfium2.PdfDocument(pdf)
    try:
        return doc[index].get_textpage().get_text_range().strip()
    finally:
        doc.close()


class TestBuilder(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.dir, True)

    def test_jpeg_is_embedded_unchanged(self):
        path = _save(self.dir, "a.jpg", Image.new("RGB", (600, 900), (200, 30, 30)), dpi=(300, 300))
        result = build_pdf([ImagePage(path, "a.jpg")], "DOC-1")
        with pikepdf.open(io.BytesIO(result.pdf)) as pdf:
            page = pdf.pages[0]
            image = next(iter(page.Resources.XObject.values()))
            self.assertEqual(image.Filter, pikepdf.Name.DCTDecode)
            self.assertEqual(bytes(image.read_raw_bytes()), path.read_bytes())
            # 600 px at 300 dpi = 2 inches
            self.assertEqual([float(v) for v in page.MediaBox], [0, 0, 144, 216])

    def test_other_formats_are_lossless(self):
        image = Image.new("RGB", (40, 30))
        image.putdata([(x * 6 % 256, y * 8 % 256, (x + y) % 256) for y in range(30) for x in range(40)])
        path = _save(self.dir, "b.png", image)
        result = build_pdf([ImagePage(path, "b.png")], "DOC-1")
        with pikepdf.open(io.BytesIO(result.pdf)) as pdf:
            xobject = next(iter(pdf.pages[0].Resources.XObject.values()))
            self.assertEqual(xobject.Filter, pikepdf.Name.FlateDecode)
            self.assertEqual(pikepdf.PdfImage(xobject).as_pil_image().tobytes(), image.tobytes())

    def test_alpha_becomes_soft_mask_and_heic_is_read(self):
        png = _save(self.dir, "c.png", Image.new("RGBA", (20, 20), (0, 0, 255, 100)))
        heic = _save(self.dir, "d.heic", Image.new("RGB", (32, 24), (0, 200, 0)))
        result = build_pdf([ImagePage(png, "c.png"), ImagePage(heic, "d.heic")], "DOC-1")
        with pikepdf.open(io.BytesIO(result.pdf)) as pdf:
            first = next(iter(pdf.pages[0].Resources.XObject.values()))
            self.assertIn("/SMask", first)
            second = next(iter(pdf.pages[1].Resources.XObject.values()))
            self.assertEqual((int(second.Width), int(second.Height)), (32, 24))

    def test_exif_orientation_and_rotation_set_page_rotation(self):
        image = Image.new("RGB", (60, 40), (10, 10, 10))
        exif = image.getexif()
        exif[0x0112] = 6
        path = _save(self.dir, "e.jpg", image, exif=exif)
        result = build_pdf([ImagePage(path, "e.jpg"), ImagePage(path, "e.jpg", rotation=90)], "DOC-1")
        with pikepdf.open(io.BytesIO(result.pdf)) as pdf:
            self.assertEqual(int(pdf.pages[0].Rotate), 90)
            self.assertEqual(int(pdf.pages[1].Rotate), 180)

    def test_low_resolution_uses_default(self):
        path = _save(self.dir, "f.jpg", Image.new("L", (300, 300)), dpi=(72, 72))
        result = build_pdf([ImagePage(path, "f.jpg")], "DOC-1", default_dpi=150)
        with pikepdf.open(io.BytesIO(result.pdf)) as pdf:
            self.assertEqual(float(pdf.pages[0].MediaBox[2]), 144)

    def test_multi_frame_tiff_gives_a_page_per_frame(self):
        frames = [Image.new("L", (10, 10), v) for v in (0, 128, 255)]
        path = self.dir / "g.tif"
        frames[0].save(path, save_all=True, append_images=frames[1:])
        result = build_pdf([ImagePage(path, "g.tif")], "DOC-1", labels=lambda count: scheme_labels("numbers", count))
        self.assertEqual(result.pages, 3)
        self.assertEqual(result.labels, ["1", "2", "3"])

    def test_page_labels_and_metadata(self):
        path = _save(self.dir, "a.png", Image.new("L", (10, 10)))
        result = build_pdf([ImagePage(path, "a.png")] * 3, "DOC-7", labels=["1r", "1v-2r", "2v"], title="A letter")
        with pikepdf.open(io.BytesIO(result.pdf)) as pdf:
            self.assertEqual([page.label for page in pdf.pages], ["1r", "1v-2r", "2v"])
            self.assertEqual(str(pdf.docinfo.Identifier), "DOC-7")
            self.assertEqual(str(pdf.docinfo.Title), "A letter")
            meta = pdf.open_metadata()
            self.assertEqual(meta["dc:identifier"], "DOC-7")
            self.assertEqual(meta["dc:title"], "A letter")
            self.assertEqual(meta[f"{{{PTE_XMP_NAMESPACE}}}pageLabels"], ["1r", "1v-2r", "2v"])
            self.assertEqual(meta[f"{{{PTE_XMP_NAMESPACE}}}pageImages"], ["a.png"] * 3)
        self.assertEqual(result.images, ["a.png"] * 3)
        self.assertEqual(read_page_images(result.pdf), [PageImage("a.png", "1r"), PageImage("a.png", "1v-2r"), PageImage("a.png", "2v")])

    def test_page_images_without_archive_path(self):
        path = _save(self.dir, "b.png", Image.new("L", (10, 10)))
        result = build_pdf([ImagePage(path, "scans.zip/folder/b.png")], "DOC-8")
        self.assertEqual(result.images, ["b.png"])

    def test_wrong_number_of_labels_and_unreadable_images_fail(self):
        path = _save(self.dir, "a.png", Image.new("L", (10, 10)))
        with self.assertRaisesRegex(ImageError, "2 page labels were given for 1 pages"):
            build_pdf([ImagePage(path, "a.png")], "DOC-1", labels=["1", "2"])
        bad = self.dir / "bad.jpg"
        bad.write_bytes(b"not an image")
        with self.assertRaisesRegex(ImageError, "bad.jpg: not a readable image"):
            build_pdf([ImagePage(bad, "bad.jpg")], "DOC-1")

    def test_natural_order_and_label_schemes(self):
        self.assertEqual(sorted(["p10.jpg", "p2.jpg", "P1.jpg"], key=natural_key), ["P1.jpg", "p2.jpg", "p10.jpg"])
        self.assertEqual(scheme_labels("recto-verso", 5), ["1r", "1v", "2r", "2v", "3r"])
        with self.assertRaises(ValueError):
            scheme_labels("roman", 2)


class TestArchive(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.dir, True)

    def _zip(self, entries: dict[str, bytes]) -> Path:
        path = self.dir / "upload.zip"
        with zipfile.ZipFile(path, "w") as zf:
            for name, data in entries.items():
                zf.writestr(name, data)
        return path

    def test_images_are_unpacked_with_generated_names_and_others_skipped(self):
        path = self._zip({"../evil.jpg": b"x", "scans/2.png": b"y", "__MACOSX/._2.png": b"z", "notes.txt": b"t", "inner.zip": b"z"})
        result = expand_zip(path, self.dir / "out", Limits())
        self.assertEqual([image.name for image in result.images], ["scans/2.png"])
        for image in result.images:
            self.assertEqual(image.path.parent, self.dir / "out")
        self.assertEqual({s.name: s.reason for s in result.skipped}, {
            "../evil.jpg": "invalid path",
            "__MACOSX/._2.png": "hidden or system file",
            "notes.txt": "not an image",
            "inner.zip": "nested archives are not unpacked",
        })

    def test_limits(self):
        from fastapi_app.lib.pdf_from_images.archive import ArchiveError
        path = self._zip({"a.jpg": b"x" * 100, "b.jpg": b"y" * 100})
        with self.assertRaisesRegex(ArchiveError, "More than 1 images"):
            expand_zip(path, self.dir / "o1", Limits(max_files=1))
        with self.assertRaisesRegex(ArchiveError, "larger than"):
            expand_zip(path, self.dir / "o2", Limits(max_total_bytes=150))


class TestStamp(unittest.TestCase):
    def test_every_page_gets_doc_id_and_label_below_the_displayed_page(self):
        tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, tmp, True)
        path = _save(tmp, "a.png", Image.new("L", (300, 400), 255))
        built = build_pdf([ImagePage(path, "a.png", rotation=r) for r in (0, 90, 180, 270)], "EX-1906-001", labels=["1r", "1v", "2r", "2v"])
        stamped = stamp_pdf(built.pdf, "EX-1906-001")
        self.assertEqual(_page_text(stamped, 1), "EX-1906-001 · 1v")
        doc = pypdfium2.PdfDocument(stamped)
        for index in range(4):
            page = doc[index]
            textpage = page.get_textpage()
            # text bounding box in PDF user space, mapped to the displayed page through the rotation
            left, bottom, right, top = textpage.get_charbox(0)
            width, height = page.get_size()
            rotation = page.get_rotation()
            # the stamp lies in the strip that was added at the displayed bottom
            displayed_y = {0: bottom, 90: width - right, 180: height - top, 270: left}[rotation]
            self.assertLess(displayed_y, 16, f"page {index} rotation {rotation}")
        doc.close()
        # the original is unchanged
        with pikepdf.open(io.BytesIO(built.pdf)) as pdf:
            self.assertEqual([float(v) for v in pdf.pages[0].MediaBox], [0, 0, 72, 96])

    def test_pages_without_labels_get_numbers(self):
        tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, tmp, True)
        path = _save(tmp, "a.png", Image.new("L", (30, 30), 255))
        stamped = stamp_pdf(build_pdf([ImagePage(path, "a.png")] * 2, "D").pdf, "D")
        self.assertEqual(_page_text(stamped, 1), "D · 2")


class TestFromImagesRoute(unittest.TestCase):
    """The route and the job, with a real job manager on a memory store."""

    def setUp(self):
        import gc
        import os
        from unittest.mock import MagicMock, patch
        from fastapi import FastAPI
        from fastapi.testclient import TestClient
        from fastapi_jobqueue import MemoryJobStore

        from fastapi_app.config import get_settings
        from fastapi_app.lib.core.database import DatabaseManager
        from fastapi_app.lib.core.db_utils import close_all_connections
        from fastapi_app.lib.core.dependencies import get_file_repository, get_file_storage, require_authenticated_user
        from fastapi_app.lib.core.locking import reset_locks_db_initialized
        from fastapi_app.lib.jobs import create_job_manager, set_job_manager
        from fastapi_app.lib.jobs import manager as manager_module
        from fastapi_app.lib.pdf_from_images import service
        from fastapi_app.lib.repository.file_repository import FileRepository
        from fastapi_app.lib.storage.file_storage import FileStorage
        from fastapi_app.routers import files_from_images

        self.test_dir = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.test_dir, True)
        self.enterContext(patch.dict(os.environ, {"DATA_ROOT": str(self.test_dir)}))
        get_settings.cache_clear()
        reset_locks_db_initialized()
        saved_manager = manager_module._manager

        def restore():
            manager_module._manager = saved_manager
            get_settings.cache_clear()
            reset_locks_db_initialized()
            close_all_connections()
            gc.collect()
        self.addCleanup(restore)

        self.user = {"username": "alice", "roles": ["user"], "groups": []}
        db = DatabaseManager(self.test_dir / "test.db")
        self.repo = FileRepository(db)
        self.storage = FileStorage(self.test_dir / "files", db)
        self.enterContext(patch.object(service, "_file_repository", lambda: self.repo))
        self.enterContext(patch.object(service, "_file_storage", lambda: self.storage))
        self.enterContext(patch.object(files_from_images, "check_file_access", lambda file, user, op: True))
        auth_manager = MagicMock()
        auth_manager.get_user_by_username.side_effect = lambda username: self.user if username == "alice" else None
        self.enterContext(patch("fastapi_app.lib.jobs.auth.get_auth_manager", lambda: auth_manager))

        self.manager = create_job_manager(MemoryJobStore())
        self.manager.poll_interval = 0.02
        set_job_manager(self.manager)
        app = FastAPI(lifespan=self.manager.lifespan)
        app.include_router(files_from_images.router)
        app.dependency_overrides[require_authenticated_user] = lambda: self.user
        app.dependency_overrides[get_file_repository] = lambda: self.repo
        app.dependency_overrides[get_file_storage] = lambda: self.storage
        self.client = TestClient(app).__enter__()
        self.addCleanup(self.client.__exit__, None, None, None)

    def wait_for(self, job: dict, timeout: float = 30) -> dict:
        deadline = time.monotonic() + timeout
        while job["status"] in ("queued", "active"):
            if time.monotonic() > deadline:
                raise AssertionError(f"Job did not finish: {job}")
            time.sleep(0.02)
            job = self.client.portal.call(self.manager.get, job["id"]).model_dump(mode="json")
        return job

    @staticmethod
    def _png(value: int) -> bytes:
        out = io.BytesIO()
        Image.new("L", (20, 20), value).save(out, format="PNG")
        return out.getvalue()

    def _zip(self) -> bytes:
        out = io.BytesIO()
        with zipfile.ZipFile(out, "w") as zf:
            zf.writestr("p10.png", self._png(10))
            zf.writestr("p2.png", self._png(2))
            zf.writestr("readme.txt", b"hello")
        return out.getvalue()

    def post(self, files: list[tuple[str, bytes]], **form: str):
        return self.client.post(
            "/files/from-images",
            files=[("files", (name, data)) for name, data in files],
            data={"doc_id": "EX-1", **form},
        )

    def test_zip_upload_creates_new_document(self):
        response = self.post([("scans.zip", self._zip())], label_scheme="recto-verso")
        self.assertEqual(response.status_code, 202, response.text)
        job = self.wait_for(response.json())
        self.assertEqual(job["status"], "done", job.get("error"))
        result = job["result"]
        self.assertEqual((result["doc_id"], result["pages"], result["labels"]), ("EX-1", 2, ["1r", "1v"]))
        self.assertEqual(result["skipped"], [{"name": "scans.zip/readme.txt", "reason": "not an image"}])
        file = self.repo.get_file_by_stable_id(result["stable_id"])
        self.assertEqual((file.doc_id, file.file_type, file.doc_collections), ("EX-1", "pdf", ["_inbox"]))
        self.assertEqual(file.file_metadata["images"], ["scans.zip/p2.png", "scans.zip/p10.png"])
        # the staging directory is removed
        self.assertEqual(list((self.test_dir / "jobs" / "staging").iterdir()), [])

        # printed copy
        response = self.client.get(f"/files/{result['stable_id']}/print")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(_page_text(response.content, 1), "EX-1 · 1v")

    def test_cli_upload_with_derived_metadata(self):
        """bin/upload-images.py: a directory with description.json; derived fields filled through the TEI mappings."""
        import argparse
        import importlib.util
        from unittest.mock import patch
        from fastapi_app.lib.metadata import MetadataField, XmpProperty, XPathMapping, read_pdf_xmp, read_xmp, register_metadata_fields, unregister_metadata_fields

        spec = importlib.util.spec_from_file_location("upload_images", Path(__file__).parents[3] / "bin" / "upload-images.py")
        cli = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(cli)

        name = MetadataField(id="test.name", label="Name", tei=XPathMapping((".//tei:titleStmt/tei:title[@type='main']",), 'fileDesc/titleStmt/title[@type="main"]'))
        title = MetadataField(id="core.title", label="Title", role="title", derived=True, xmp=XmpProperty("http://purl.org/dc/elements/1.1/", "dc", "title", "LangAlt"), tei=XPathMapping((".//tei:titleStmt/tei:title",), "fileDesc/titleStmt/title"))
        doc_id = MetadataField(id="test.doc_id", label="Document ID", tei=XPathMapping((".//tei:publicationStmt/tei:idno",), "fileDesc/publicationStmt/idno"))
        register_metadata_fields(["test-variant"], [title, name, doc_id], "test-cli")
        self.addCleanup(unregister_metadata_fields, "test-cli")

        directory = self.test_dir / "batch" / "folder-name"
        directory.mkdir(parents=True)
        (directory / "b.png").write_bytes(self._png(1))
        (directory / "a.png").write_bytes(self._png(2))
        (directory / "description.json").write_text(json.dumps({
            "fields": {"test.name": "A letter", "test.doc_id": "LETTER-1"},
            "pages": [{"file": "b.png", "label": "1r"}, {"file": "a.png", "label": "1v", "rotation": 90}],
        }))
        args = argparse.Namespace(collection="", variant="test-variant", extractor="", option=[], doc_id_field="test.doc_id")
        document = cli.collect_document(directory, {"fields": {"test.name": "default"}}, args)
        self.assertEqual((document.doc_id, document.labels, document.rotations), ("LETTER-1", ["1r", "1v"], [0, 90]))
        self.assertEqual([p.name for p in document.images], ["b.png", "a.png"])

        client = object.__new__(cli.Client)
        client.session_id = None
        client.request = lambda method, path, body=None, headers=None: self.client.request(method, path.removeprefix("/api/v1"), content=body, headers=headers).json()
        with patch.object(cli.urllib.request, "urlopen", side_effect=AssertionError("no network")):
            job = self.wait_for(client.upload(document))
        self.assertEqual(job["status"], "done", job.get("error"))
        file = self.repo.get_file_by_stable_id(job["result"]["stable_id"])
        self.assertEqual(file.file_metadata["images"], ["b.png", "a.png"])
        self.assertEqual(file.doc_metadata["title"], "A letter")
        pdf_path = self.storage.get_file_path(file.id, "pdf")
        values = read_xmp(read_pdf_xmp(pdf_path), [title, name, doc_id])
        self.assertEqual(values.get("core.title"), "A letter")
        self.assertEqual([(p.image, p.label) for p in read_page_images(pdf_path)], [("b.png", "1r"), ("a.png", "1v")])

    def test_given_order_and_labels(self):
        response = self.post([("b.png", self._png(1)), ("a.png", self._png(2))], order="given", labels=json.dumps(["x", "y"]), rotations=json.dumps([0, 90]))
        job = self.wait_for(response.json())
        self.assertEqual(job["status"], "done", job.get("error"))
        file = self.repo.get_file_by_stable_id(job["result"]["stable_id"])
        self.assertEqual(file.file_metadata["images"], ["b.png", "a.png"])
        self.assertEqual(file.file_metadata["page_labels"], ["x", "y"])

    def test_existing_doc_id_is_rejected(self):
        first = self.wait_for(self.post([("a.png", self._png(1))]).json())
        self.assertEqual(first["status"], "done")
        response = self.post([("a.png", self._png(2))])
        self.assertEqual(response.status_code, 409)
        self.assertIn("exists already", response.json()["detail"])

    def test_invalid_requests_are_rejected_at_once(self):
        self.assertEqual(self.post([("a.pdf", b"%PDF")]).status_code, 400)
        self.assertEqual(self.post([("a.png", self._png(1))], label_scheme="roman").status_code, 400)
        self.assertEqual(self.post([("a.png", self._png(1))], rotations="[45]").status_code, 400)
        self.assertEqual(self.post([("a.png", self._png(1))], labels="{}").status_code, 400)
        self.assertEqual(self.post([("a.png", self._png(1))], doc_id=" ").status_code, 400)
        self.assertEqual(self.client.portal.call(self.manager.list), [])

    def test_metadata_values_go_into_xmp_info_and_doc_metadata(self):
        from fastapi_app.lib.metadata import read_xmp, get_metadata_fields
        values = {"core.title": "Brief an X", "core.authors": [{"given": "Anna", "family": "Muster"}], "core.date": "1906"}
        response = self.post([("a.png", self._png(1))], label_scheme="numbers", metadata=json.dumps(values))
        job = self.wait_for(response.json())
        self.assertEqual(job["status"], "done", job.get("error"))
        file = self.repo.get_file_by_stable_id(job["result"]["stable_id"])
        self.assertEqual(file.doc_metadata["title"], "Brief an X")
        data = self.storage.read_file(file.id, "pdf")
        with pikepdf.open(io.BytesIO(data)) as pdf:
            packet = pdf.Root.Metadata.read_bytes().decode("utf-8")
            self.assertEqual(str(pdf.docinfo.Title), "Brief an X")
            self.assertEqual(str(pdf.docinfo.Author), "Muster, Anna")
            meta = pdf.open_metadata()
            # the builder's properties are kept
            self.assertEqual(meta["dc:identifier"], "EX-1")
            self.assertEqual(meta[f"{{{PTE_XMP_NAMESPACE}}}pageLabels"], ["1"])
        self.assertEqual(read_xmp(packet, get_metadata_fields(None)), values)

    def test_unknown_metadata_fields_are_rejected(self):
        response = self.post([("a.png", self._png(1))], metadata=json.dumps({"no.such": "x"}))
        self.assertEqual(response.status_code, 400)
        self.assertIn("no.such", response.json()["detail"])
        response = self.post([("a.png", self._png(1))], metadata=json.dumps({"core.authors": "x" and [1]}))
        self.assertEqual(response.status_code, 400)

    def test_extraction_after_the_pdf(self):
        from unittest.mock import patch
        from fastapi_app.lib.extraction import job_types as extraction_job_types
        from fastapi_app.lib.extraction import run as extraction_run
        from tests.unit.fastapi.test_extraction import MockExtractor

        seen: list[dict] = []

        class RecordingExtractor(MockExtractor):
            async def extract(self, pdf_path=None, xml_content=None, options=None):
                seen.append(dict(options or {}))
                return await super().extract(pdf_path=pdf_path, xml_content=xml_content, options=options)

        def create_extractor(extractor_id: str):
            if extractor_id != "mock-extractor":
                raise KeyError(extractor_id)
            return RecordingExtractor()

        self.enterContext(patch.object(extraction_run, "create_extractor", create_extractor))
        self.enterContext(patch.object(extraction_run, "extract_pdf_text", lambda path: ""))
        self.enterContext(patch.object(extraction_job_types, "_file_repository", lambda: self.repo))
        self.enterContext(patch.object(extraction_job_types, "_file_storage", lambda: self.storage))
        response = self.post([("a.png", self._png(1))], extractor="mock-extractor", variant="mock-default", extractor_options=json.dumps({"doi": "10.1/x"}))
        job = self.wait_for(response.json())
        self.assertEqual(job["status"], "done", job.get("error"))
        result = job["result"]
        self.assertIsNone(result["extraction_error"])
        tei = self.repo.get_file_by_stable_id(result["xml"])
        self.assertEqual((tei.doc_id, tei.pdf_stable_id, tei.doc_collections), ("EX-1", result["stable_id"], ["_inbox"]))
        self.assertEqual((seen[0]["variant_id"], seen[0]["doi"]), ("mock-default", "10.1/x"))
        self.assertEqual(set(self.manager.store.steps(job["id"])), {"stored", "extract"})

        # a failing extraction keeps the PDF
        response = self.post([("a.png", self._png(2))], doc_id="EX-2", extractor="no-such-extractor")
        with self.assertLogs("fastapi_app.lib.pdf_from_images.service", level="WARNING"):
            job = self.wait_for(response.json())
        self.assertEqual(job["status"], "done", job.get("error"))
        self.assertIsNone(job["result"]["xml"])
        self.assertIn("Unknown extractor", job["result"]["extraction_error"])
        self.assertIsNotNone(self.repo.get_file_by_stable_id(job["result"]["stable_id"]))

    def test_unreadable_image_fails_the_job(self):
        with self.assertLogs("fastapi_jobqueue", level="WARNING"):
            job = self.wait_for(self.post([("a.png", b"not a png")]).json())
        self.assertEqual(job["status"], "error")
        self.assertIn("a.png: not a readable image", job["error"]["message"])
        self.assertEqual(job["error"]["status"], 400)
        self.assertEqual(self.repo.get_files_by_doc_id("EX-1"), [])


if __name__ == "__main__":
    unittest.main()
