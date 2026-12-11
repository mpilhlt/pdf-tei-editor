# Collection Management

Technical reference for the collection management system.

## Overview

Collections organize documents into groups. Documents can belong to multiple collections simultaneously. Access control is enforced through project memberships (see [Access Control](access-control.md)).

## Backend (FastAPI)

### Data Storage

**Location**: `data/db/collections.json`

**Schema**:

```json
[
  {
    "id": "collection-id",
    "name": "Display Name",
    "description": "Optional description"
  }
]
```

**Database**: Document-to-collection mapping stored in `metadata.db`:

- PDF files have `doc_collections` field (JSON array: `["collection1", "collection2"]`)
- TEI files inherit collections from their parent PDF (via `doc_id`)

### API Endpoints

**Router**: `fastapi_app/routers/collections.py`

Routes under `/api/v1/collections`: `GET ""` (list), `GET /{collection_id}`, `POST ""` (create), `PUT /{collection_id}` (admin), `POST /{collection_id}/rename` (admin), `GET /{collection_id}/files`, `DELETE /{collection_id}`.

#### GET /api/v1/collections

Returns collections filtered by RBAC:

- Wildcard role or member of a project with `*` collections: all collections
- Regular users: only the collections of their projects
- Anonymous: empty list

**Implementation**:

```python
accessible_collection_ids = get_user_collections(current_user, settings.db_dir)
# Returns: None (all), [] (none), or [ids] (specific)
```

#### POST /api/v1/collections

Creates new collection. Requires admin or reviewer role.

**Request**:

```json
{
  "id": "collection-id",
  "name": "Display Name",  // Optional, defaults to id
  "description": ""
}
```

### RBAC Integration

**Function**: `get_user_collections(user, db_dir)` in `fastapi_app/lib/permissions/user_utils.py`

**Logic**:

1. Check user roles for `*` → return `None` (all collections)
2. Load the projects the user is a member of (`get_user_projects()`)
3. If a project's collections contain `*` → return `None`
4. Return union of all project collections

**Files List Filtering**: `fastapi_app/routers/files_list.py`

```python
accessible_collections = get_user_collections(current_user, settings.db_dir)
if accessible_collections is not None:
    # Filter documents where ANY collection is accessible
    files_data = [
        doc_group for doc_group in documents_map.values()
        if any(col in accessible_collections for col in doc_group.collections)
    ]
```

### File Operations

**Copy**: `POST /api/v1/files/copy`

- Adds destination collection to document's collections array
- Document appears in both source and destination collections

**Move**: `POST /api/v1/files/move`

- Replaces document's collections array with destination collection
- Document only appears in destination collection

Both operations update the PDF file's `doc_collections` field in the database.

## Frontend

### State Management

**Location**: `app/src/state.js`

**Type Definition**:

```javascript
/**
 * @typedef {object} CollectionInfo
 * @property {string} id - Unique collection identifier
 * @property {string} name - Display name for the collection
 * @property {string} description - Collection description
 */
```

**State Property**: `collections: CollectionInfo[] | null`

### Loading Collections

**Plugin**: `app/src/plugins/filedata/plugin.js`

Collections are loaded with the file data and projects via `apiClient.listCollections()` and stored in state alongside fileData.

**Validation**: Warns if documents reference non-existent collections (doesn't block).

### API Client

**Location**: `app/src/plugins/client/plugin.js`

**Methods**:

- `getCollections()` - GET /api/v1/collections (`apiClient.listCollections()`)
- `createCollection(id, name, description)` - POST /api/v1/collections (`apiClient.createCollections()`)
- `copyFiles(pdf, destinationCollection)` - POST /api/v1/files/copy
- `moveFiles(pdf, destinationCollection)` - POST /api/v1/files/move

**Hand-maintained Client**: `app/src/modules/api-client-v1.js`

- Update the matching method by hand in the same change as any backend route change

### Display

**Helper Function**: `getCollectionName(collectionId, collections)` in `app/src/modules/file-data-utils.js`

Returns display name from collections state, with fallbacks:

1. Special case: `"__unfiled"` → `"Unfiled"`
2. Collection name from state
3. Fallback: `collectionId.replaceAll("_", " ")`

**Used by**: the `file-selection-drawer` and `file-selection` plugins

### Grouping

**Function**: `groupFilesByCollection(fileData)` in `app/src/modules/file-data-utils.js`

Groups documents by collection for UI display. Documents with multiple collections appear in all collection groups.

**Implementation**:

```javascript
for (const collection_name of file.collections) {
  groups[collection_name] ||= []
  groups[collection_name].push(file);
}
```

**Used by**: the `file-selection-drawer` and `file-selection` plugins

### Move/Copy UI

**Plugin**: `app/src/plugins/move-files/plugin.js` (`showBatchDialog()`, used by the file selection drawer)
**Template**: `app/src/plugins/move-files/move-files-dialog.html`

**Features**:

- Populate select from `state.collections`
- Checkbox toggles copy vs move mode
- Button to create new collection

## Special Collections

- `_inbox`: Default for newly extracted documents
- `__unfiled`: Client-side placeholder for documents with no collections

## Common Issues

### Document not appearing in collection

1. Check database: `SELECT doc_id, doc_collections FROM files WHERE doc_id = '...'`
2. Verify RBAC: One of the user's projects must include at least one of the document's collections
3. Check frontend reload: the file data must be reloaded after move/copy
4. Verify grouping: Documents appear in ALL their collections (not just first)

### Collections not loading

1. Check API endpoint: `GET /api/v1/collections` with session header
2. Verify `apiClient` methods in `app/src/modules/api-client-v1.js` match the router
3. Check browser console for errors in the `filedata` plugin reload

### New collection not appearing

1. Verify creation succeeded: Check `data/db/collections.json`
2. Ensure RBAC allows access: One of the user's projects must include the collection
3. Check if file data was reloaded after creation

## Related Documentation

- [Access Control System](access-control.md) - RBAC and collection-based access control
- [Architecture Overview](architecture.md) - Complete system architecture
- [API Reference](api-reference.md) - Complete FastAPI endpoint documentation
