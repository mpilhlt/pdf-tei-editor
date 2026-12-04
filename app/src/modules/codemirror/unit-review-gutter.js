// @ts-check

/**
 * CodeMirror gutter for unit review marking: a thin status strip left of the line numbers. The
 * first line of a unit that is not OK, disputed or changed after a not-OK review adds a wider tab
 * with a speech bubble at the top of the strip (one text line high, also when the line wraps),
 * which invites a click to open the review.
 *
 * The markers are computed outside CodeMirror (by the unit-review plugin) and set with
 * {@link setUnitReviewMarkersEffect}; between two updates they are mapped through document changes.
 *
 * Exports:
 *   setUnitReviewMarkersEffect — StateEffect replacing all markers
 *   buildUnitReviewMarkers — builds the marker set from per-line states
 *   unitReviewGutter — the gutter extension (state field, gutter and theme)
 *
 * @import { EditorView, BlockInfo } from '@codemirror/view'
 * @import { Text, Extension } from '@codemirror/state'
 */

import { StateField, StateEffect, RangeSet, RangeSetBuilder, Prec } from '@codemirror/state';
import { EditorView as View, gutter, GutterMarker } from '@codemirror/view';

/**
 * Visual state of one line
 * @typedef {'ok'|'not-ok'|'disputed'|'stale'|'uncertain'|'drag'} LineMarkState
 */

/**
 * @typedef {object} LineMark
 * @property {number} line - 1-based line number
 * @property {LineMarkState} state
 * @property {string} title - Tooltip text
 * @property {BubbleKind} [bubble] - Adds a tab with this speech bubble to the strip
 */

/**
 * Speech bubble of a tab: `comment` (a review has a comment), `plain` (no comment), `dots` (disputed)
 * @typedef {'comment'|'plain'|'dots'} BubbleKind
 */

/** Paths of the Bootstrap icons chat-left-text-fill, chat-left-fill and chat-left-dots-fill */
const BUBBLE_PATHS = {
  comment: 'M0 2a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4.414a1 1 0 0 0-.707.293L.854 15.146A.5.5 0 0 1 0 14.793zm3.5 1a.5.5 0 0 0 0 1h9a.5.5 0 0 0 0-1zm0 2.5a.5.5 0 0 0 0 1h9a.5.5 0 0 0 0-1zm0 2.5a.5.5 0 0 0 0 1h5a.5.5 0 0 0 0-1z',
  plain: 'M2 0a2 2 0 0 0-2 2v12.793a.5.5 0 0 0 .854.353l2.853-2.853A1 1 0 0 1 4.414 12H14a2 2 0 0 0 2-2V2a2 2 0 0 0-2-2z',
  dots: 'M0 2a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4.414a1 1 0 0 0-.707.293L.854 15.146A.5.5 0 0 1 0 14.793zm5 4a1 1 0 1 0-2 0 1 1 0 0 0 2 0m4 0a1 1 0 1 0-2 0 1 1 0 0 0 2 0m3 1a1 1 0 1 0 0-2 1 1 0 0 0 0 2'
}

class StripMarker extends GutterMarker {
  /**
   * @param {LineMarkState} state
   * @param {string} title
   * @param {BubbleKind} [bubble]
   */
  constructor(state, title, bubble) {
    super();
    this.state = state;
    this.title = title;
    this.bubble = bubble;
  }

  /** @param {GutterMarker} other */
  eq(other) {
    return other instanceof StripMarker && other.state === this.state && other.title === this.title && other.bubble === this.bubble;
  }

  toDOM() {
    const el = document.createElement('div');
    el.className = `cm-ur-strip cm-ur-${this.state}`;
    if (this.bubble) {
      el.classList.add('cm-ur-tab', `cm-ur-bubble-${this.bubble}`);
      const tab = document.createElement('div');
      tab.className = 'cm-ur-bubble';
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 16 16');
      svg.setAttribute('aria-hidden', 'true');
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', BUBBLE_PATHS[this.bubble]);
      svg.append(path);
      tab.append(svg);
      el.append(tab);
    }
    if (this.title) el.title = this.title;
    return el;
  }
}

// sets the gutter width only (wide enough for a tab), never shown
const spacer = new StripMarker(/** @type {LineMarkState} */ ('spacer'), '', 'plain');

/** @type {import('@codemirror/state').StateEffectType<RangeSet<GutterMarker>>} */
export const setUnitReviewMarkersEffect = StateEffect.define();

const markerField = StateField.define({
  create: () => /** @type {RangeSet<GutterMarker>} */ (RangeSet.empty),
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setUnitReviewMarkersEffect)) return effect.value;
    }
    return value.map(tr.changes);
  }
});

/**
 * Builds the marker set for the given line states.
 * @param {Text} doc
 * @param {LineMark[]} marks
 * @returns {RangeSet<GutterMarker>}
 */
export function buildUnitReviewMarkers(doc, marks) {
  const builder = new RangeSetBuilder();
  for (const mark of [...marks].sort((a, b) => a.line - b.line)) {
    if (mark.line < 1 || mark.line > doc.lines) continue;
    builder.add(doc.line(mark.line).from, doc.line(mark.line).from, new StripMarker(mark.state, mark.title, mark.bubble));
  }
  return /** @type {RangeSet<GutterMarker>} */ (builder.finish());
}

const theme = View.baseTheme({
  '.cm-unit-review-gutter .cm-gutterElement': { padding: '0 2px 0 0', cursor: 'pointer' },
  '.cm-unit-review-gutter': { minWidth: '18px' },
  '.cm-ur-strip': { width: '4px', height: '100%' },
  '.cm-ur-tab': { position: 'relative' },
  '.cm-ur-bubble': {
    position: 'absolute', top: '0', left: '0', width: '16px', height: '1.4em', maxHeight: '100%',
    borderRadius: '0 3px 3px 0', background: 'inherit', color: 'white',
    display: 'flex', alignItems: 'center', justifyContent: 'center'
  },
  '.cm-ur-stale > .cm-ur-bubble': { background: '#8a8f98' },
  '.cm-ur-bubble svg': { width: '10px', height: '10px', fill: 'currentColor' },
  '.cm-ur-bubble:hover': { filter: 'brightness(0.9)' },
  '.cm-ur-ok': { background: '#2f9e57' },
  '.cm-ur-not-ok': { background: '#d64545' },
  '.cm-ur-disputed': { background: '#e0a020' },
  '.cm-ur-stale': { background: 'repeating-linear-gradient(180deg, #8a8f98 0 3px, transparent 3px 6px)' },
  '.cm-ur-uncertain': { background: 'repeating-linear-gradient(180deg, #e0a020 0 3px, transparent 3px 6px)' },
  '.cm-ur-drag': { background: '#0b6bcb' }
});

/**
 * Handlers for mouse events on the strip
 * @typedef {object} UnitReviewGutterHandlers
 * @property {(view: EditorView, line: BlockInfo, event: MouseEvent) => boolean} mousedown
 * @property {(view: EditorView, line: BlockInfo, event: MouseEvent) => boolean} mouseover
 */

/**
 * The gutter extension. It is placed before all other gutters.
 * @param {UnitReviewGutterHandlers} handlers
 * @returns {Extension}
 */
export function unitReviewGutter(handlers) {
  return [
    markerField,
    Prec.highest(gutter({
      class: 'cm-unit-review-gutter',
      markers: view => view.state.field(markerField),
      initialSpacer: () => spacer,
      domEventHandlers: {
        mousedown: (view, line, event) => handlers.mousedown(view, line, /** @type {MouseEvent} */ (event)),
        mouseover: (view, line, event) => handlers.mouseover(view, line, /** @type {MouseEvent} */ (event))
      }
    })),
    theme
  ];
}
