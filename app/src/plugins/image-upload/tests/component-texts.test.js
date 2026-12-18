#!/usr/bin/env node

/**
 * Translation of the fixed texts of `<pte-photographs>` and `<pte-metadata-form>` from the catalog
 * of the image-upload plugin.
 *
 * @testCovers app/src/plugins/image-upload/component-texts.js
 */

import { describe, it, after } from 'node:test'
import assert from 'node:assert'
import { readFileSync } from 'node:fs'
import { componentTranslator } from '../component-texts.js'
import { addCatalog, flattenCatalog, resetCatalogs, setAvailableLocales, setLocale } from '../../../modules/i18n.js'
import { TEXTS as PHOTOGRAPHS_TEXTS } from '../../../../public/components/pte-photographs.js'
import { TEXTS as FORM_TEXTS } from '../../../../public/components/pte-metadata-form.js'

/**
 * @param {string} locale
 * @returns {Record<string, any>}
 */
const catalog = locale => JSON.parse(readFileSync(new URL(`../locales/${locale}.json`, import.meta.url), 'utf8'))

describe('image-upload component texts', () => {
  after(() => resetCatalogs())

  it('has the English texts of the components in the catalog', () => {
    const { components } = catalog('en')
    assert.deepStrictEqual(components.photographs, PHOTOGRAPHS_TEXTS)
    assert.deepStrictEqual(components.metadata_form, FORM_TEXTS)
  })

  it('translates from the catalog of the locale, undefined for unknown keys', () => {
    resetCatalogs()
    addCatalog('de', flattenCatalog('image-upload', catalog('de')))
    setAvailableLocales(['en', 'de'])
    setLocale('de')
    const photographs = componentTranslator('photographs')
    assert.strictEqual(photographs('sort'), 'Nach Namen sortieren')
    assert.strictEqual(photographs('page_label', { number: 3 }), 'Bezeichnung der Seite 3')
    assert.strictEqual(photographs('no_such_key'), undefined)
    assert.strictEqual(componentTranslator('metadata_form')('given_name'), 'Vorname')
  })
})
