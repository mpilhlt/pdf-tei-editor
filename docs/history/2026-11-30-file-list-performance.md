# File list performance (#994)

`GET /api/v1/files/list` took 1 to 43 s per call in production.

## Profile

Synthetic database with 2,000 documents (1 to 2 PDFs and 2 to 12 TEI versions each, about 17,000 rows, one gold version per document), measured by calling the route function directly:

| Step | Before | After |
| --- | --- | --- |
| `repo.list_files()` | 4.6 s | 0.35 s |
| Per-document `get_pdf_for_document()` (2,000 calls) | 3.3 s | removed |
| Per-document `get_document_pdfs()` (2,000 calls) | 0.2 s | one query |
| Whole route | 8.4 s | 1.1 s |
| Response serialization | 0.04 s | 0.04 s |

The response for this data set is 6.4 MB of JSON.

## Cause

`canonical_pdf_sql()` looks up the most recently changed gold version of a document. Without table statistics, SQLite resolved `g.is_gold_standard = 1` through the partial index `idx_is_gold`, i.e. it walked the gold versions of *all* documents and filtered them by `doc_id`. The expression runs once per PDF row in `list_files()` (through `listed_file_sql()`) and once per document in `get_pdf_for_document()`, so the cost grew with documents × gold versions. This explains why the request got slower as the instance grew.

## Changes

- `canonical_pdf_sql()` writes the condition as `+g.is_gold_standard = 1`, which keeps SQLite from using `idx_is_gold` for it, so both subqueries search `idx_doc_id_type (doc_id, file_type)`. This also speeds up every other query that uses `listed_file_sql()` / `canonical_pdf_sql()`. A unit test checks the query plan.
- The files list route takes the canonical PDF of each document from the list it already loaded (the only PDF of a document in that list is its canonical one) and the PDFs of all documents from one query (`FileRepository.get_all_document_pdfs()`), instead of two queries per document.
- The response is byte-identical to the previous implementation on the synthetic data set, including deleted canonical PDFs and gold versions attached to older PDFs.

## Other questions from the issue

- `refresh=true` is ignored by the server; the database is always current. The frontend parameter does not cause extra server work.
- The list query only reads; in WAL mode, concurrent saves do not block readers. The previous implementation acquired a pooled connection about 4,000 times per request, which is now 2.
- What remains (about 1 s for 17,000 rows) is mostly converting rows to Pydantic models and parsing their JSON columns. The response is not compressed by the app; if the reverse proxy does not gzip JSON responses, enabling it there would reduce the transfer time considerably.
