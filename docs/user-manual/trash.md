# Trash

Deleting a document or a version does not remove it right away: it goes to the trash, from where it can be restored. Files in the trash are deleted permanently after a number of days (30 by default), or earlier by an administrator.

## Opening the trash

Open the trash with the recycle button in the footer of the file selection drawer, whose badge shows how many deletions the trash holds, or with **Tools > Files > Trash**.

![The footer of the file selection drawer with the buttons for import, export, deleting a collection, a new collection, moving documents, the recycle button with the badge "2", and Close](../images/trash-drawer-button.png)

*The recycle button in the footer of the file selection drawer opens the trash.*

You see the deleted files that you could delete yourself, in the collections you have access to. Administrators see all deleted files.

![The Trash dialog with the note "Deleted files are kept for 30 days and then deleted permanently", a filter field, and two rows: a gold version of the document "Page breaks without n attribute", selected, and a whole document "Page breaks with n attribute" with its PDF and gold version, each with the time it was deleted, by whom, and when it will be deleted permanently. Below the buttons Empty trash, Delete permanently, Restore and Close](../images/trash-dialog.png)

*The Trash dialog: one row for each deletion.*

Each row is one deletion: a single version, a version with its history, or a whole document with its PDF and versions. It shows the document's title, its id and collections, the deleted files, when and by whom they were deleted, and when they will be deleted permanently. The filter field above the list searches the titles and document ids.

## Restoring files

Check the rows to restore and click **Restore**. All files of a row come back together, so a document deleted with all its versions is complete again. When you restore a version whose document has no PDF left, the document's PDF is restored with it. If you restore a single row, the restored document is opened.

- A restored Gold Standard becomes a normal version if the document has received another Gold Standard in the meantime.
- Bookmarks on a version in the trash are shown greyed out and come back when the version is restored.
- Files deleted before the trash was introduced may have lost their content; they are marked *content missing, cannot be restored* and can only be deleted permanently.

## Deleting files permanently

Only administrators can delete files permanently. **Delete permanently** deletes the checked rows, **Empty trash** deletes everything in the trash. Both ask for confirmation and cannot be undone. Deleting a file permanently also deletes its bookmarks and access permissions.

Files are also deleted permanently once they have been in the trash for the number of days set in the configuration key `files.trash.retention-days` (default 30). The server checks this once a day, and **Admin > Garbage Collection** applies the same limit. Set the key to `0` to keep deleted files until an administrator deletes them:

```bash
npm run manage-remote -- config set files.trash.retention-days 90
```
