# OCR progress: uncounted phases

The progress dialog of OCR and "Extraction after OCR" jobs showed stale progress:

- "Repairing footnote numbers, page 70 of 70" for a long time after the repair had finished.
- "Optimizing images" with the counts of a finished optimization step.
- "Extracting with GROBID Extraction" with a full (100 %) progress bar.

## Causes

1. fastapi-jobqueue kept `done`, `total`, `unit`, `eta_seconds` and `value` of the previous phase when a new phase was reported without them. `value` was only recomputed when both counts were known, so a phase reported with `done=None, total=None` kept the previous percentage.
2. OCRmyPDF does work that it does not run on its executor and therefore does not count: building the text layer from the hOCR files (`OcrGrafter.finalize()`), finding and extracting the images to optimize, and saving the optimized PDF. The plugin's executor only reports the counted steps, so this work was shown under the last counted step (the footnote repair, or an optimization step).

## Changes

- fastapi-jobqueue v0.2.2 (`JobContext._apply`): a new phase resets `value`, `done`, `total`, `unit` and `eta_seconds` unless the report gives them; a report that clears `done` or `total` makes `value` None. The frontend then shows the phase as indeterminate.
- OCRmyPDF plugin (`fastapi_app/plugins/ocrmypdf/ocrmypdf_plugin.py`):
  - After the OCR step and the footnote repair, the executor reports "Building the text layer".
  - After any other counted step, the executor reports the step's phase again without counts.
  - An `optimize_pdf` hook reports "Optimizing images" before OCRmyPDF's own optimization runs (only when optimization is on), then delegates to `ocrmypdf.builtin_plugins.optimize.optimize_pdf`.

The footnote repair itself is quick (it reads the page analyses written during recognition and rewrites the hOCR files of the pages with repairs); it keeps its per-page counts.

Measured on a synthetic 70-page scan (cloud session): text layer about 2.5 s, image extraction and saving about 1 to 2 s each. On real scans these steps take longer, which is why they need their own phase.

## Lock release race (fastapi-jobqueue v0.2.3)

The CI of the version bump failed in an OCR unit test that found the PDF still locked by the finished job. Cause: the job queue's run monitor polls the store and cancels a run that is no longer `active`; when it read the store right after the run stored the finished status, it cancelled the run before `hooks.release()` released the file locks. The race existed since the first version of the library (`tests/unit/fastapi/test_ocr.py` failed in about half of the local runs with v0.2.1 too). v0.2.3 stops the monitor before a run finishes; `pyproject.toml` pins v0.2.3.
