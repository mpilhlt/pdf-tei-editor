# PDFs from images, upload methods and copies for printing

2026-12-10. Phase 4 (part) of the proposal in `docs/history/2026-12-10-document-metadata-and-image-upload.md` (PR #1147), built in parallel with the metadata registry (track A, merged into this branch) and the archival edition plugin (pte-plugins).

## What was built

- `fastapi_app/lib/pdf_from_images/`: builder (JPEG unchanged, others Flate, HEIC via pillow-heif, EXIF orientation as `/Rotate`, `/PageLabels`, document ID in XMP and Info), ZIP handling with limits, the job `files.from-images`, the margin stamp for printed copies, metadata values written with the registry's `build_xmp()`.
- `POST /api/v1/files/from-images`, `GET /api/v1/files/{id}/print`.
- `extract_in_job()` in `fastapi_app/lib/extraction/job_types.py`, so that the job (and plugin jobs) can extract from the new PDF without calling the private run functions; requested by the archival edition track.
- Extraction toolbar: split button with `registerUploadMethod()`; backend endpoints with `category: "upload"`.
- `<pte-photographs>` in `app/public/components/` for plugin upload pages.
- PDF viewer: printer button for the stamped copy.

## Decisions taken during the work

- The stamp is a strip added below each page (the page grows by 16 pt), not text over the image, so it never covers the facsimile. "Below" is the bottom of the displayed page, after `/Rotate`.
- Images below 100 dpi are treated as without resolution (phones write 72 dpi), default 300 dpi.
- Multi-frame TIFFs give one page per frame; labels are therefore checked against the page count after the build.
- ZIP archives are unpacked in the browser by the component (so that their pages can be ordered and labelled) and on the server for API clients.
- A failed extraction after the PDF is stored does not fail the job: the PDF is kept and the result has `extraction_error`.

## Not yet done

- The registry-driven form renderer for upload pages: waits for `GET /api/v1/metadata/fields` from the metadata registry work.
