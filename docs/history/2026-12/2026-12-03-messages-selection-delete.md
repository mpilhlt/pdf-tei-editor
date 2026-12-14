# Messages dialog: selection, bulk actions, age filter (issue #1011)

## Changes

- Messages dialog: a checkbox on every row and a "Select all" checkbox (checked, indeterminate or clear). The buttons "Mark as read", "Mark as unread" and "Delete" act on the selection; the selection survives list reloads for messages that are still listed. Delete asks for confirmation.
- Date filter "Any date" / "Older than 1 month" (30 days), sent as `older_than_days` to `GET /api/v1/messages`.
- `POST /api/v1/messages/delete` (`{keys}`), returns the unread count and notifies the user's other sessions (`messagesChanged`).

## Storage

Messages derived from files (`c:`, `r:`, `q:` keys) are rebuilt from the TEI, so deleting them cannot remove the row: a new table `deleted_message (key, recipient, deleted_at)` in `messages.db` hides them from `MessageStore.list_messages` (and so from the unread count and "Mark all as read"). It is created by `CREATE TABLE IF NOT EXISTS` with the schema, needs no migration, survives a rebuild, and is per recipient. Direct messages (`d:`) have no source and are deleted with their read state.

Garbage collection removes deletions whose message no longer exists (`orphaned_deletions` in the GC details), like orphaned read state.

A deleted review mark keeps its key, so it stays hidden even if the mark's comment is edited later. A new comment or reply has a new key and shows up as usual.

## Tests

- `tests/unit/fastapi/test_messages_indexer.py` (`TestDeletion`): hidden after re-index/rebuild, per recipient, `created_before`, GC.
- `tests/api/v1/messages.test.js`: `older_than_days`, delete + rebuild.
- `tests/e2e/tests/messages-selection.spec.js`: select all/none, mark read/unread, delete with confirmation.
