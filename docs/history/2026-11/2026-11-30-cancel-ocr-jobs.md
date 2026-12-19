# Cancelled OCR jobs that kept running

A cancelled "OCR correction" job (LLM correction of a whole document's text layer) kept showing "Cancelling…" for minutes.

## Causes

- Jobs are cancelled cooperatively: the handler sees a cancel at its next progress report. The LLM correction pass reports after each window, so a cancel waited until the model had answered the current window, which can take minutes.
- Text recognition with OCRmyPDF: the progress report of a finished page raised `JobCancelled` inside OCRmyPDF's executor loop. OCRmyPDF drops the queued pages only on `KeyboardInterrupt` and on `Exception`s; `JobCancelled` is a `BaseException`, so the executor's `with` block waited for every remaining page before the cancel took effect.

## Fix

- `await_cancellable()` in `fastapi_app/lib/ocr/progress.py` awaits a call and checks the progress reporter's cancel check every second; on a cancel it cancels the call and raises `JobCancelled`. `correct_text_layer()` awaits each window's review through it. This covers the "OCR correction" job and the LLM correction after text recognition.
- `FootnoteMarkerExecutor` turns a cancel raised in a page's progress report into a `KeyboardInterrupt` for OCRmyPDF's loop and raises the original `JobCancelled` after it. Only pages already being recognized finish.

The `cancel_task` option of fastapi-jobqueue (cancel the handler's task) was not used: it would also interrupt the steps after the result is stored, which a cancel must no longer stop.
