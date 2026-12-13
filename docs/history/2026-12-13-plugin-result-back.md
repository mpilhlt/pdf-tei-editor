# Plugin pages open other endpoints in the result dialog, with Back (issue #484)

The Collection Coverage Overview (pte-plugins `collection-overview`) opened Annotation Progress in a new browser tab that showed only the page, without the application. The reporter expected it in the same dialog, as when Annotation Progress is opened from the Reports menu.

- New sandbox method `executePlugin(pluginId, endpointName, params)` (`app/src/modules/backend-plugin-sandbox.js`, plugin API 1.22): runs a backend plugin endpoint and shows its result in the result dialog in place of the calling page. The `backend-plugins` plugin keeps the replaced result in a history; the dialog's new Back button shows it again. Closing the dialog or opening a result from a menu or link clears the history.
- The SSE subscriptions of an iframe that is replaced in the dialog are removed.
- E2E: `tests/e2e/tests/plugin-result-back.spec.js` (fixture plugin `test-plugin`).
- pte-plugins: `collection-overview` calls `sandbox.executePlugin('annotation-progress', 'show_progress', …)` when shown in the dialog (a separate window still opens another window); `annotation-progress` accepts variant `none` (documents without a variant), which the coverage rows without a variant link to.

Found while reproducing: plugin pages load jQuery and DataTables from CDNs (issue #1197).
