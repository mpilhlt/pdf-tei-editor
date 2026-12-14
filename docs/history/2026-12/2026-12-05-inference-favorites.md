# Favorite inference models (issue #1085)

Spec: https://github.com/mpilhlt/pdf-tei-editor/issues/1085. Visual concepts: ![Concepts](2026-12-05-inference-favorites-concepts.png)

## Decisions (Christian, 2026-12-05)

- Concept A: the outline star of a model only shows while its row is hovered or focused; a favorite's filled star always shows, in the provider group and in the Favorites group.
- Favorites are stored per user on the server, not in the browser.
- The star is mouse-only, like the admin copy button.

## Implementation

- Backend: a generic per-user preference store, `data/db/user-preferences.db` (`fastapi_app/lib/user_preferences/store.py`), served at `/api/v1/users/me/preferences/{key}` (GET/PUT/DELETE, own user only). Keys are `<plugin>.<name>`, values JSON of at most 16 KB. `rename_user` moves the rows, the `user-preferences` GC task removes those of removed users.
- Frontend (`app/src/plugins/inference-settings.js`): the favorites are loaded with the providers and stored as `inference-settings.favorites` (`[{provider_id, model_id, label}]`). The Favorites group lists them in provider order, followed by favorites the provider list does not contain (greyed out, label from the stored entry, not selectable, never dropped automatically).
- Shoelace closes an open submenu when the entry under the pointer is removed. A star click therefore never rebuilds the submenu: it updates the stars in place and inserts an added favorite into the Favorites group; a removed favorite keeps its entry (outline star) until the submenu is rebuilt the next time it opens.
- New API: `getFavorites()`, `isFavorite()`, `toggleFavorite()` on the plugin, for model pickers of other plugins.
