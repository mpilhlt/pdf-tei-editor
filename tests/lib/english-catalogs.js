/**
 * Loads the English catalogs into `app/src/modules/i18n.js`, so that `t()` returns the English
 * messages in JS unit tests instead of the keys (#1227). `tests/unit-test-runner.js` preloads this
 * module with `--import`; when running a test file directly, pass
 * `--import ./tests/lib/english-catalogs.js` as well.
 *
 * Loaded: the catalogs of the core and the frontend plugins (`app/src/**\/locales/en.json`) and the
 * server catalog (`fastapi_app/locales/en.json`, namespace `server`). Tests of the i18n runtime set up
 * their own catalogs with `resetCatalogs()` and `addCatalog()`.
 */

import { readFileSync } from 'fs';
import path from 'path';
import { srcDir, projectRoot } from '../../scripts/build/lib/paths.js';
import { buildCatalogs, collectCatalogSources } from '../../scripts/build/generate-locales.js';
import { addCatalog, flattenCatalog, FALLBACK_LOCALE } from '../../app/src/modules/i18n.js';

const sources = collectCatalogSources(srcDir).filter(source => source.locale === FALLBACK_LOCALE);
const english = buildCatalogs(sources, file => readFileSync(file, 'utf8')).get(FALLBACK_LOCALE) ?? {};
const server = JSON.parse(readFileSync(path.join(projectRoot, 'fastapi_app', 'locales', `${FALLBACK_LOCALE}.json`), 'utf8'));
addCatalog(FALLBACK_LOCALE, { ...english, ...flattenCatalog('server', server) });
