/**
 * Translations of the texts that the CodeMirror packages show themselves: fold markers, the search
 * panel, the lint panel and screen reader announcements (`EditorState.phrases`). CodeMirror looks a
 * text up by its English wording and replaces `$` in it.
 *
 * @import { Extension } from '@codemirror/state'
 */

import { EditorState } from '@codemirror/state'
import { t } from '../i18n.js'

/**
 * The English texts of CodeMirror and how to translate them. `t()` runs when CodeMirror shows the
 * text: editors are created when the plugins are, before the catalogs are loaded.
 * @type {Record<string, () => string>}
 */
const PHRASES = {
  // @codemirror/language
  'Fold line': () => t('common:codemirror.fold_line'),
  'Unfold line': () => t('common:codemirror.unfold_line'),
  'folded code': () => t('common:codemirror.folded_code'),
  'unfold': () => t('common:codemirror.unfold'),
  'to': () => t('common:codemirror.to'),
  // @codemirror/search
  'Find': () => t('common:codemirror.find'),
  'Replace': () => t('common:codemirror.replace_label'),
  'next': () => t('common:codemirror.next'),
  'previous': () => t('common:codemirror.previous'),
  'all': () => t('common:codemirror.all'),
  'match case': () => t('common:codemirror.match_case'),
  'regexp': () => t('common:codemirror.regexp'),
  'by word': () => t('common:codemirror.by_word'),
  'replace': () => t('common:codemirror.replace'),
  'replace all': () => t('common:codemirror.replace_all'),
  'close': () => t('common:codemirror.close'),
  'current match': () => t('common:codemirror.current_match'),
  'on line': () => t('common:codemirror.on_line'),
  'Go to line': () => t('common:codemirror.go_to_line'),
  'go': () => t('common:codemirror.go'),
  'replaced $ matches': () => t('common:codemirror.replaced_matches'),
  'replaced match on line $': () => t('common:codemirror.replaced_match_on_line'),
  // @codemirror/lint
  'Diagnostics': () => t('common:codemirror.diagnostics'),
  'No diagnostics': () => t('common:codemirror.no_diagnostics'),
  // @codemirror/autocomplete, @codemirror/view, @codemirror/commands
  'Completions': () => t('common:codemirror.completions'),
  'Control character': () => t('common:codemirror.control_character'),
  'Selection deleted': () => t('common:codemirror.selection_deleted')
}

/**
 * The phrases in the active locale: a map whose values are looked up when CodeMirror reads them.
 * @returns {Extension}
 */
export function editorPhrases() {
  /** @type {Record<string, string>} */
  const map = {}
  for (const [phrase, translate] of Object.entries(PHRASES)) {
    Object.defineProperty(map, phrase, { get: translate, enumerable: true })
  }
  return EditorState.phrases.of(map)
}
