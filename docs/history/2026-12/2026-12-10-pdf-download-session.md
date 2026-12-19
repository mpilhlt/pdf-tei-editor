# PDF download and print copy returned 401

Christian (2026-12-10): `GET /api/v1/files/{id}/print` answered 401 Unauthorized.

The PDF viewer's download and printer buttons clicked an `<a download>` link to the file URL. A navigation sends no `X-Session-ID` header and the app sets no session cookie, so the server saw no session. Both buttons now fetch the file with the session header (`client.downloadFile(id, {print})`) and download the `Blob` through an object URL. `client.getPrintCopyUrl()` was removed. Opening the URL directly in the browser stays unauthorized by design.
