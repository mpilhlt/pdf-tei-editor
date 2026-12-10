#!/usr/bin/env python3
"""
Create documents from directories of images (photographs, scans) in a PDF-TEI-Editor.

Each document is a directory with its images and an optional `description.json`, the file that
"Save draft" of the "Document from images" dialog writes:

    {
      "variant": "archival-edition",
      "doc_id": "NL-Meyer-0042",
      "collection": "meyer",
      "fields": {"archival.doc_type": "letter", "archival.date": "[1962-03?]", ...},
      "pages": [{"file": "IMG_0231.jpg", "label": "1r"}, {"file": "IMG_0232.jpg", "label": "1v", "rotation": 90}],
      "extractor": "archival-edition-embedded",
      "extractor_options": {"transcribe": "yes", "provider_id": "anthropic", "model_id": "claude-opus-5-5"}
    }

`fields` holds the values of the metadata fields of the variant by field id. Without `pages`, all
images of the directory are uploaded in the natural order of their names, numbered 1, 2, ... A
directory with a single ZIP file instead of images uploads the ZIP. Without `doc_id`, the value of
the field named by --doc-id-field, else the directory name, is the document ID. `--defaults` names a
JSON file of the same form whose values apply to every document unless its description sets them,
e.g. the holding institution of a box of letters.

Each document is sent to POST /api/v1/files/from-images, which builds the PDF (the values in its
XMP metadata) and, with an extractor, extracts the TEI document from it in a background job.
Documents whose ID exists already are reported and skipped. The script authenticates with a
personal access token (--token or API_TOKEN in the environment or in a .env file of the current
directory) and uses only the Python standard library.

Usage:
    python bin/upload-images.py --url https://editor.example.org --collection meyer --variant archival-edition \\
        --extractor archival-edition-embedded batch/*/
    python bin/upload-images.py --defaults box-12.json --no-wait batch/
"""

import argparse
import json
import mimetypes
import os
import re
import sys
import time
import urllib.error
import urllib.request
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

IMAGE_SUFFIXES = {".jpg", ".jpeg", ".png", ".tif", ".tiff", ".webp", ".heic", ".heif", ".bmp", ".gif"}
DESCRIPTION_FILE = "description.json"
UPLOAD_PATH = "/api/v1/files/from-images"
FINISHED = {"done", "error", "cancelled", "expired"}


FieldValue = str | list[str] | list[dict[str, str]]


@dataclass
class Document:
    """One document to upload."""

    directory: Path
    doc_id: str
    collection: str
    variant: str
    fields: dict[str, FieldValue]
    extractor: str
    extractor_options: dict[str, str]
    images: list[Path] = field(default_factory=list)
    labels: list[str] = field(default_factory=list)
    rotations: list[int] = field(default_factory=list)
    archive: Path | None = None


def natural_key(name: str) -> list[int | str]:
    """Sort key that orders IMG_2 before IMG_10."""
    return [int(part) if part.isdigit() else part.lower() for part in re.split(r"(\d+)", name)]


def read_env_token() -> str:
    """API_TOKEN from the environment or a .env file in the current directory."""
    token = os.environ.get("API_TOKEN", "")
    env_file = Path(".env")
    if not token and env_file.is_file():
        for line in env_file.read_text(encoding="utf-8").splitlines():
            key, _, value = line.partition("=")
            if key.strip() == "API_TOKEN":
                token = value.strip().strip("'\"")
    return token


def load_json(path: Path) -> dict[str, Any]:
    with path.open(encoding="utf-8") as f:
        data = json.load(f)
    if not isinstance(data, dict):
        raise ValueError(f"{path}: expected a JSON object")
    return data


def _is_empty(value: object) -> bool:
    return value is None or (isinstance(value, str) and not value.strip()) or (isinstance(value, list) and not value)


def collect_document(directory: Path, defaults: dict[str, Any], args: argparse.Namespace) -> Document:
    """Read a document directory and its description; the description wins over the defaults, both over the arguments."""
    description_path = directory / DESCRIPTION_FILE
    description = load_json(description_path) if description_path.is_file() else {}

    def setting(key: str, fallback: str) -> str:
        return str(description.get(key) or defaults.get(key) or fallback or "")

    fields: dict[str, FieldValue] = {**defaults.get("fields", {}), **description.get("fields", {})}
    fields = {k: v.strip() if isinstance(v, str) else v for k, v in fields.items() if not _is_empty(v)}
    doc_id = setting("doc_id", "")
    if not doc_id and args.doc_id_field and isinstance(fields.get(args.doc_id_field), str):
        doc_id = str(fields[args.doc_id_field])
    document = Document(
        directory=directory,
        doc_id=doc_id or directory.name,
        collection=setting("collection", args.collection),
        variant=setting("variant", args.variant),
        fields=fields,
        extractor=setting("extractor", args.extractor),
        extractor_options={**defaults.get("extractor_options", {}), **dict(args.option), **description.get("extractor_options", {})},
    )
    if args.doc_id_field and args.doc_id_field not in document.fields:
        document.fields[args.doc_id_field] = document.doc_id

    images = sorted((p for p in directory.iterdir() if p.suffix.lower() in IMAGE_SUFFIXES), key=lambda p: natural_key(p.name))
    archives = [p for p in directory.iterdir() if p.suffix.lower() == ".zip"]
    pages = description.get("pages") or []
    if pages:
        by_name = {p.name: p for p in images}
        for page in pages:
            name = str(page.get("file", ""))
            if name not in by_name:
                raise ValueError(f"{directory}: image {name!r} of description.json not found")
            document.images.append(by_name[name])
            document.labels.append(str(page.get("label") or len(document.labels) + 1))
            document.rotations.append(int(page.get("rotation") or 0))
    elif images:
        document.images = images
        document.labels = [str(i + 1) for i in range(len(images))]
        document.rotations = [0] * len(images)
    elif len(archives) == 1:
        document.archive = archives[0]
    else:
        raise ValueError(f"{directory}: no images and not exactly one ZIP file")
    return document


def multipart(parts: list[tuple[str, str | None, bytes, str]]) -> tuple[bytes, str]:
    """Encode (name, filename, data, content type) parts as multipart/form-data."""
    boundary = uuid.uuid4().hex
    body = bytearray()
    for name, filename, data, content_type in parts:
        body += f"--{boundary}\r\n".encode()
        disposition = f'form-data; name="{name}"'
        if filename is not None:
            disposition += f'; filename="{filename}"'
        body += f"Content-Disposition: {disposition}\r\nContent-Type: {content_type}\r\n\r\n".encode()
        body += data + b"\r\n"
    body += f"--{boundary}--\r\n".encode()
    return bytes(body), f"multipart/form-data; boundary={boundary}"


class Client:
    """Minimal client of the editor's HTTP API with a session from a personal access token."""

    def __init__(self, base_url: str, token: str) -> None:
        self.base_url = base_url.rstrip("/")
        response = self.request("POST", "/api/v1/auth/token-login", headers={"Authorization": f"Bearer {token}"})
        self.session_id = response.get("sessionId") or response.get("session_id")
        if not self.session_id:
            raise RuntimeError("Login failed: no session in the response")

    def request(self, method: str, path: str, body: bytes | None = None, headers: dict[str, str] | None = None) -> dict[str, Any]:
        """Send a request and return the JSON response; HTTPError is raised for error statuses."""
        all_headers = {"Accept": "application/json", **(headers or {})}
        if getattr(self, "session_id", None):
            all_headers["X-Session-ID"] = str(self.session_id)
        request = urllib.request.Request(self.base_url + path, data=body, method=method, headers=all_headers)
        with urllib.request.urlopen(request, timeout=600) as response:
            data = response.read()
        return json.loads(data) if data else {}

    def upload(self, document: Document) -> dict[str, Any]:
        """Submit the document; returns the job."""
        def text(name: str, value: str) -> tuple[str, str | None, bytes, str]:
            return (name, None, value.encode("utf-8"), "text/plain; charset=utf-8")

        parts: list[tuple[str, str | None, bytes, str]] = [text("doc_id", document.doc_id), text("order", "given")]
        if document.collection:
            parts.append(text("collection", document.collection))
        if document.variant:
            parts.append(text("variant", document.variant))
        if document.fields:
            parts.append(text("metadata", json.dumps(document.fields)))
        if document.archive is None:
            parts.append(text("labels", json.dumps(document.labels)))
            parts.append(text("rotations", json.dumps(document.rotations)))
        if document.extractor:
            parts.append(text("extractor", document.extractor))
            parts.append(text("extractor_options", json.dumps(document.extractor_options)))
        files = [document.archive] if document.archive is not None else document.images
        for path in files:
            content_type = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
            parts.append(("files", path.name, path.read_bytes(), content_type))
        body, content_type = multipart(parts)
        return self.request("POST", UPLOAD_PATH, body, {"Content-Type": content_type})

    def wait(self, job_id: str, interval: float = 3.0) -> dict[str, Any]:
        """Poll a job until it is finished."""
        last_phase = ""
        while True:
            job = self.request("GET", f"/api/v1/jobs/{job_id}")
            progress = job.get("progress") or {}
            phase = str(progress.get("phase") or "")
            if phase and phase != last_phase:
                print(f"    {phase}")
                last_phase = phase
            if job.get("status") in FINISHED:
                return job
            time.sleep(interval)


def error_detail(error: urllib.error.HTTPError) -> str:
    """The detail of an error response."""
    try:
        detail = json.loads(error.read() or b"{}").get("detail")
    except ValueError:
        detail = None
    if isinstance(detail, dict):
        detail = detail.get("message") or json.dumps(detail)
    return str(detail or error.reason)


def find_documents(paths: list[Path]) -> list[Path]:
    """Document directories: the given directories, or their subdirectories if they hold no images."""
    result: list[Path] = []
    for path in paths:
        if not path.is_dir():
            raise ValueError(f"{path} is not a directory")
        has_content = any(p.suffix.lower() in IMAGE_SUFFIXES | {".zip"} for p in path.iterdir())
        if has_content:
            result.append(path)
        else:
            result.extend(sorted((p for p in path.iterdir() if p.is_dir()), key=lambda p: natural_key(p.name)))
    return result


def key_value(text: str) -> tuple[str, str]:
    """An extractor option `key=value`."""
    key, sep, value = text.partition("=")
    if not sep or not key.strip():
        raise argparse.ArgumentTypeError(f"expected key=value, got {text!r}")
    return key.strip(), value


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Create documents from directories of images.")
    parser.add_argument("paths", nargs="+", type=Path, help="Document directories, or directories that contain them")
    parser.add_argument("--url", default=os.environ.get("API_BASE_URL", "http://localhost:8000"), help="Base URL of the editor (default: API_BASE_URL or http://localhost:8000)")
    parser.add_argument("--token", default="", help="Personal access token (default: API_TOKEN)")
    parser.add_argument("--collection", default="", help="Collection of the new documents, unless a description names one")
    parser.add_argument("--variant", default="", help="Variant whose metadata fields the descriptions use, unless a description names one")
    parser.add_argument("--extractor", default="", help="Extractor that creates the TEI document from each PDF, unless a description names one")
    parser.add_argument("--option", action="append", type=key_value, default=[], metavar="KEY=VALUE", help="Extractor option, e.g. model_id=... (repeatable)")
    parser.add_argument("--doc-id-field", default="", help="Metadata field that holds the document ID (read from and written to the fields)")
    parser.add_argument("--defaults", type=Path, help="JSON file with values shared by all documents (same form as description.json)")
    parser.add_argument("--no-wait", action="store_true", help="Submit the jobs without waiting for them to finish")
    parser.add_argument("--dry-run", action="store_true", help="Only check the directories and show what would be uploaded")
    args = parser.parse_args(argv)

    defaults = load_json(args.defaults) if args.defaults else {}
    documents: list[Document] = []
    problems = 0
    for directory in find_documents(args.paths):
        try:
            documents.append(collect_document(directory, defaults, args))
        except ValueError as e:
            print(f"SKIPPED {e}", file=sys.stderr)
            problems += 1

    for document in documents:
        source = document.archive.name if document.archive else f"{len(document.images)} image(s)"
        target = f"collection {document.collection or '(inbox)'}" + (f", extractor {document.extractor}" if document.extractor else "")
        print(f"{document.doc_id}: {source} -> {target}")
    if args.dry_run:
        return 1 if problems else 0

    token = args.token or read_env_token()
    if not token:
        print("Provide a personal access token via --token or API_TOKEN", file=sys.stderr)
        return 2
    client = Client(args.url, token)
    jobs: list[tuple[Document, str]] = []
    for document in documents:
        try:
            job = client.upload(document)
        except urllib.error.HTTPError as e:
            label = "EXISTS" if e.code == 409 else "FAILED"
            print(f"{label} {document.doc_id}: {error_detail(e)}", file=sys.stderr)
            problems += 1
            continue
        print(f"SUBMITTED {document.doc_id}: job {job.get('id')}")
        jobs.append((document, str(job.get("id"))))

    if not args.no_wait:
        for document, job_id in jobs:
            print(f"{document.doc_id}: waiting for job {job_id}")
            job = client.wait(job_id)
            if job.get("status") == "done":
                result = job.get("result") or {}
                if result.get("extraction_error"):
                    print(f"PDF ONLY {document.doc_id}: PDF {result.get('stable_id')}, extraction failed: {result['extraction_error']}", file=sys.stderr)
                    problems += 1
                elif result.get("xml"):
                    print(f"DONE {document.doc_id}: PDF {result.get('stable_id')}, TEI {result.get('xml')}")
                else:
                    print(f"DONE {document.doc_id}: PDF {result.get('stable_id')}")
            else:
                message = (job.get("error") or {}).get("message", job.get("status"))
                print(f"FAILED {document.doc_id}: {message}", file=sys.stderr)
                problems += 1
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
