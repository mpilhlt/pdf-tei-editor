# Withdrawn not-OK reviews delete their message

Christian asked whether removing a not-OK review removes the message to the annotator. It did not: the message index (`fastapi_app/lib/messages/indexer.py`) settled every not-OK mark that disappeared from a saved file, and a mark that was simply removed got the note "unit edited".

Decision (Christian, 2026-12-03): a withdrawn review deletes the message.

Implementation: `index_file()` drops an unsettled not-OK mark occurrence (`r:` key, not an LLM run) when its unit fingerprint is still in the file and the reviewer has no mark on it. The message is removed by `refresh_message()` once no copy of the document holds the mark any more, and its read state is deleted, so a later not-OK mark on the same unit arrives unread. Marks changed to OK and marks of edited units still settle.
