# OCR LLM review survives provider timeouts

2026-11-30. The whole-document OCR LLM review (client job `ocr.llm-review`) stopped at window 3 of 36 with "The server did not respond in time (504)" while the KISSKI provider did not answer.

## Cause

The browser drives the review: one `POST /api/v1/ocr/llm-review` per page window. A completion has a read timeout of 180 s and urllib3 repeats a timed-out request once, so a stalled window keeps the request open for more than 360 s. The reverse proxy in front of the instance closed it after about 300 s (first attempt timed out at 14:23:13, 504 at 14:25:11) and answered 504 with an HTML page. The client reported that as the job's error; the server's own 502 came a minute later, when nobody waited for it. Any error of a window ended the whole run.

## Changes

- `/ocr/llm-review` gives up a window after `ocr.llm-review.window-timeout` seconds (default 240) and answers 502 "The model did not answer within N seconds".
- `/ocr/llm-review` takes `page` (0-based within the window) to review one page of a window (`llm_review.split_window()`); the plan returns the pages of each window (`windows`).
- `ocr-review.js`: a window that fails with 5xx or a network error is requested again after 10 s and 30 s, then page by page (each page twice). Pages that still fail are saved as `skipped_pages` in the window's step, the run goes on, and a notification names them at the end. 4xx errors stop the run as before; three completely failed windows in a row stop it as well (the provider is likely down). Retries are reported in the job widget, which also checks for a cancel.
- `client.js`: JSON 5xx responses carry their status in `ServerError.statusCode`.

## Not changed

The server-side "OCR correction" pass (`llm_correction.py`) still stops at the first failed window and keeps the corrections found before.
