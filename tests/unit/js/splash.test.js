/**
 * Unit tests for the splash screen module
 *
 * @testCovers app/src/modules/splash.js
 */

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', { url: 'http://localhost/' });
// @ts-ignore
global.window = dom.window;
// @ts-ignore
global.document = dom.window.document;
// @ts-ignore
global.sessionStorage = dom.window.sessionStorage;

const { hideSplash, configureSplash, isSplashVisible, SPLASH_SEEN_KEY } = await import('../../../app/src/modules/splash.js');

/** Fresh module state per test: the module memoizes the hiding promise */
async function freshModule() {
  return import(`../../../app/src/modules/splash.js?t=${Math.random()}`);
}

describe('splash screen', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="splash"></div>';
    document.documentElement.classList.remove('no-splash');
    sessionStorage.clear();
  });

  it('removes the splash screen and records that the session has seen it', async () => {
    configureSplash({ minDuration: 0, fadeDuration: 0 });
    assert.strictEqual(isSplashVisible(), true);
    await hideSplash();
    assert.strictEqual(document.getElementById('splash'), null);
    assert.strictEqual(sessionStorage.getItem(SPLASH_SEEN_KEY), '1');
    assert.strictEqual(isSplashVisible(), false);
  });

  it('returns the same promise on repeated calls and resolves without a splash screen', async () => {
    const splash = await freshModule();
    splash.configureSplash({ minDuration: 0, fadeDuration: 0 });
    document.body.innerHTML = '';
    const first = splash.hideSplash();
    assert.strictEqual(splash.hideSplash(), first);
    await first;
  });

  it('waits for the rest of the minimum duration and fades out', async () => {
    const splash = await freshModule();
    const minDuration = performance.now() + 80;
    splash.configureSplash({ minDuration, fadeDuration: 30 });
    const start = performance.now();
    const hiding = splash.hideSplash();
    await new Promise(resolve => setTimeout(resolve, 90));
    assert.ok(document.getElementById('splash')?.classList.contains('splash-hiding'), 'fading out');
    await hiding;
    assert.ok(performance.now() - start >= 100, 'waited for minimum duration and fade');
    assert.strictEqual(document.getElementById('splash'), null);
  });

  it('removes a splash screen that bootstrap.js has hidden without waiting', async () => {
    const splash = await freshModule();
    splash.configureSplash({ minDuration: 60000, fadeDuration: 60000 });
    document.documentElement.classList.add('no-splash');
    await splash.hideSplash();
    assert.strictEqual(document.getElementById('splash'), null);
  });
});
