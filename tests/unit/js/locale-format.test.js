/**
 * Formatting of dates, times, relative times and numbers in the locale of the user interface,
 * not the browser's.
 *
 * @testCovers app/src/modules/locale-format.js
 * @testCovers app/src/modules/relative-time.js
 */

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert';
import { setLocale } from '../../../app/src/modules/i18n.js';
import { formatDateTime, formatDate, formatTime, formatNumber, formatRelativeTime, toDate } from '../../../app/src/modules/locale-format.js';
import { relativeTime } from '../../../app/src/modules/relative-time.js';

const WHEN = '2026-12-16T10:15:00Z';
const UTC = { timeZone: 'UTC' };

describe('locale-format', () => {
  beforeEach(() => setLocale('en'));

  it('formats in the active locale', () => {
    assert.strictEqual(formatNumber(1234.5), '1,234.5');
    assert.strictEqual(formatDate(WHEN, { dateStyle: 'long', ...UTC }), 'December 16, 2026');
    setLocale('de');
    assert.strictEqual(formatNumber(1234.5), '1.234,5');
    assert.strictEqual(formatDate(WHEN, { dateStyle: 'long', ...UTC }), '16. Dezember 2026');
    assert.strictEqual(formatTime(WHEN, { timeStyle: 'short', ...UTC }), '10:15');
  });

  it('formats date and time with the default styles', () => {
    setLocale('de');
    assert.strictEqual(formatDateTime(WHEN, { dateStyle: 'medium', timeStyle: 'short', ...UTC }), '16.12.2026, 10:15');
  });

  it('returns an empty string for missing and invalid values', () => {
    for (const value of [null, undefined, '', 'not a date']) {
      assert.strictEqual(formatDateTime(value), '');
      assert.strictEqual(formatRelativeTime(value), '');
    }
    assert.strictEqual(toDate(0)?.getTime(), 0);
  });

  it('formats relative times in the active locale', () => {
    const now = Date.parse(WHEN);
    assert.strictEqual(formatRelativeTime(now - 5 * 60_000, now), '5 minutes ago');
    assert.strictEqual(formatRelativeTime(now - 86_400_000, now), 'yesterday');
    setLocale('de');
    assert.strictEqual(formatRelativeTime(now - 5 * 60_000, now), 'vor 5 Minuten');
    assert.strictEqual(formatRelativeTime(now + 2 * 86_400_000, now), 'übermorgen');
  });

  it('keeps relativeTime() for its callers', () => {
    setLocale('de');
    assert.match(relativeTime(new Date(Date.now() - 3 * 3_600_000).toISOString()), /^vor 3 Stunden$/);
  });
});
