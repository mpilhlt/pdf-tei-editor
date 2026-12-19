# Jobs survive worker restarts (#1018)

## Problem

Upgrading a plugin restarts the worker processes, which failed every running job: fastapi-jobqueue requeues the server jobs of a stopping worker only if their type is `resumable`, and none of the editor's server job types was. The restart dialogs did not say which jobs were running.

## Changes

- `ocr`, `ocr.llm-correction`, `extract` and `backup-restore.backup` are resumable. The OCR handlers save a step once a result is stored (`ocr:stored`, `ocr:llm-correction`, `llm-correction:stored`), so a resumed run neither runs the engine or the LLM pass again nor stores a duplicate PDF. These steps ignore a requested cancel, since the result exists already. The backup removes a partial ZIP and starts over.
- A worker that stops while the OCR engine runs stops the engine at its next progress report (`OcrEngineRun.stop()`), instead of waiting up to 30 minutes for the thread, which also held up the restart of the other workers (uvicorn joins each old worker before replacing the next).
- `GET /api/v1/plugins/admin/restart/jobs` lists the running jobs that a restart interrupts and whether each resumes; "Apply plugin changes" and "Upgrade all" show them in their confirmation.
- Test fix: the LLM correction route tests removed their temporary directory before the app stopped, which failed about one run in 15.

## Not covered

A text recognition cut off before its result is stored starts over (OCRmyPDF cannot continue a file). Client jobs run by a route (text corrections) still fail with their request; they are listed as failing.
