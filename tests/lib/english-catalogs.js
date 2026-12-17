/**
 * Loads the English catalogs into `app/src/modules/i18n.js`, so that `t()` returns the English
 * messages in JS unit tests instead of the keys (#1227). `tests/unit-test-runner.js` preloads this
 * module with `--import`; when running a test file directly, pass
 * `--import ./tests/lib/english-catalogs.js` as well.
 *
 * Loaded: the catalogs of the core and the frontend plugins (`app/src/**\/locales/en.json`), the
 * server catalog (`fastapi_app/locales/en.json`, namespace `server`) and the catalogs of the backend
 * plugins (`fastapi_app/plugins/<dir>/locales/en.json`, namespace `plugin.<id>`), which their frontend
 * extensions use through `getDependency('i18n')`. Tests of the i18n runtime set up
 * their own catalogs with `resetCatalogs()` and `addCatalog()`.
 */

import { readFileSync } from 'fs';
import { srcDir, projectRoot } from '../../scripts/build/lib/paths.js';
import { buildCatalogs, collectCatalogSources } from '../../scripts/build/generate-locales.js';
import { collectServerCatalogs } from '../../scripts/build/check-i18n.js';
import { addCatalog, FALLBACK_LOCALE } from '../../app/src/modules/i18n.js';

const sources = collectCatalogSources(srcDir).filter(source => source.locale === FALLBACK_LOCALE);
const english = buildCatalogs(sources, file => readFileSync(file, 'utf8')).get(FALLBACK_LOCALE) ?? {};
const server = collectServerCatalogs(projectRoot).get(FALLBACK_LOCALE) ?? {};
addCatalog(FALLBACK_LOCALE, { ...english, ...server });
