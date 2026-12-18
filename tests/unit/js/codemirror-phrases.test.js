/**
 * CodeMirror's own texts are translated when CodeMirror reads them, not when the editor is created.
 *
 * @testCovers app/src/modules/codemirror/phrases.js
 */

import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert';
import { EditorState } from '@codemirror/state';
import { addCatalog, resetCatalogs, setLocale } from '../../../app/src/modules/i18n.js';
import { editorPhrases } from '../../../app/src/modules/codemirror/phrases.js';

describe('editorPhrases', () => {
  afterEach(() => resetCatalogs());

  it('looks the translation up when CodeMirror reads it', () => {
    resetCatalogs();
    // created before the catalogs are loaded, like the editors of the plugins
    const state = EditorState.create({ extensions: editorPhrases() });
    addCatalog('de', { 'common:codemirror.fold_line': 'Zeile einklappen', 'common:codemirror.replaced_matches': '$ Treffer ersetzt' });
    setLocale('de');
    assert.strictEqual(state.phrase('Fold line'), 'Zeile einklappen');
    assert.strictEqual(state.phrase('replaced $ matches', 3), '3 Treffer ersetzt');
  });

  it('leaves texts that it does not know', () => {
    const state = EditorState.create({ extensions: editorPhrases() });
    assert.strictEqual(state.phrase('Some other text'), 'Some other text');
  });
});
