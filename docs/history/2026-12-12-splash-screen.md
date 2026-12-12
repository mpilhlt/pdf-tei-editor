# Splash screen on first load

Status: implemented (issue #1184).

## Goal

On the first load of the application in a browser session, show a splash screen with the application name, the logo, the version number and the credit line "Designed by Christian Boulanger · Written by Claude · Public domain (CC0)". It stays visible until the application is ready, and the login dialog appears only after it is gone. Reloads of the page skip it.

## Today

`app/public/index.html` renders the empty layout (toolbar, split panel) at once. `bootstrap.js` loads the import map, highlight.js and `app.js`; `app.js` registers the plugins, loads the frontend extensions from the server (`loadExtensionsFromServer()`), fetches `/config/state`, installs the plugins and runs the startup phases (`start` → login gate → `authenticated` → `documentsLoaded` → `ready`). The login dialog opens in the login gate (`AuthenticationPlugin.ensureAuthenticated()` → `_showLoginDialog()`), so the user looks at an empty, half-built window for the whole time it takes to load the plugins and extensions.

## Behaviour

1. **First load only.** The splash shows when `sessionStorage` has no `pdf-tei-editor.splashShown` key. It sets the key when it closes. Reloads, the manual and guide windows (`manual.html`, `guide.html`) and plugin windows never show it. A duplicated tab copies `sessionStorage` and so skips it, which matches the session it inherits.
2. **Visible from the first paint.** The markup lives in `index.html` (a `<div id="splash">` at the top of `<body>`, styled by an inline `<style>` block so it does not wait for `app.css`). `bootstrap.js` runs in `<head>` and removes it synchronously when the key is set, before the first paint, so a reload never flashes it.
3. **Hidden when the application is ready for the user**, which is the earlier of:
   - the login gate is about to show the login dialog (no valid session, the usual case on a first load, since the session id lives in `sessionStorage`), or
   - the `ready` phase is reached (a valid session, e.g. a tab restored by the browser).
4. **Login only afterwards.** `_showLoginDialog()` awaits `splash.hide()` before `this.#ui.show()`. The splash fades out (200 ms) and is removed from the DOM, so it cannot hold the focus or intercept clicks; then the dialog opens and focuses the username field.
5. **Minimum display time** of 5 s from the navigation start (1 s at first; Christian found it barely visible, 2026-12-12). It shows only once per browser session. 0 in `application.mode: testing` (known from `publicConfig` after `/config/state`), so E2E logins do not get slower.
6. **Failure.** If the startup throws before the splash is hidden (server unreachable, `/config/state` fails, a plugin's install throws), the splash shows the error in one line and a "Reload" button instead of the progress bar, instead of leaving a blank window. A 60 s watchdog shows "The application is taking longer than usual to start" with the same button but keeps the progress bar and goes on waiting.
7. **Accessibility.** `role="status"`, `aria-live="polite"`, `aria-busy="true"` while loading; the progress bar is indeterminate; `prefers-reduced-motion` turns off the bar animation and the fade.

## Content

| Element | Source |
| --- | --- |
| Name | "PDF-TEI Editor", static text in `index.html` (same as `<title>`) |
| Logo | `favicon.svg` / `favicon-dev.svg`, the variant `bootstrap.js` already picks (blue in production, amber with `?dev`) |
| Version | `version.js`, written by the `version` build step (`scripts/build/generate-version.js`) from `package.json`; `bootstrap.js` fetches and parses it like `InfoPlugin.#loadVersion()` and fills `#splash-version`. With `?dev` and no build, the file is missing: the line shows "development" |
| Credit | "Designed by Christian Boulanger · Written by Claude · Public domain (CC0)", static text in `index.html`. It says that the app was designed by prompting Claude, not hand-written, and that the work is dedicated to the public domain (CC0), with no copyright claim. Names "Claude", not a model version, so it does not go stale |

## Code

- `app/public/index.html`: splash markup + inline style. The panel is as wide as the login dialog (31rem), which opens at the same place.
- `app/public/bootstrap.js`: sets the class `no-splash` on `<html>` in `<head>` when the key is set (hidden by CSS before the first paint) and removes the element on `DOMContentLoaded`; sets the logo of the mode, fills in the version (async), shows startup errors and the 60 s notice. Only for `entry === 'app'`.
- `app/src/modules/splash.js` (new, core module, no plugin dependencies): `hideSplash()` (honours the minimum time, fades out, removes the element, sets the `sessionStorage` key, returns the same promise on repeated calls, resolves at once when there is no splash), `configureSplash()`, `isSplashVisible()`.
- `app/src/app.js`: no delays in testing mode (`configureSplash()`); `await hideSplash()` after `app.start()`, before `setAppReady(true)`.
- Startup errors: `bootstrap.js` listens to uncaught `error` events and to the `error` event of the `app.js` script while the splash is on the page and shows the message with a Reload button. This catches failures at the top level of `app.js` without wrapping it in `try`/`catch`. A non-fatal error during the startup also shows, until the splash closes.
- `app/src/plugins/authentication/plugin.js`: `await hideSplash()` in `_showLoginDialog()` before `show()`. Importing the module directly keeps the plugin removable and the splash independent of the plugin system.

## Password managers (#1179, PR #1180)

The login form stays a native `<form>` with `autocomplete="username"`/`"current-password"`. The splash is removed (not only hidden) before the dialog opens, so password managers that scan visible forms on DOM mutation see the fields as before. Not verified with a real password manager (1Password/Bitwarden/browser built-in), since the cloud browser has none.

## Tests

- E2E (`tests/e2e/tests/splash-screen.spec.js`): a new browser context shows `#splash`, then the login dialog, and `#splash` is gone when it opens; a reload after login hides the splash from the start; the version text matches `package.json`. The login helper (`tests/e2e/tests/helpers/login-helper.js`) needs no change, since the dialog opens only after the splash is removed and the minimum time is 0 in testing mode.
- Unit (`tests/unit/js/splash.test.js`): `hideSplash()` removes the splash, sets the key, returns the same promise, respects the minimum time and the fade, skips both for a splash hidden by `bootstrap.js`.

## Visual concepts

Mockups (not in the repository), 1280×800:

- **A: Card** (`A-card.png`). Light grey page, centred white card: logo, name, version pill, indeterminate bar with status text, credit line under a divider. Calm, matches the dialogs.
- **B: Full-bleed brand** (`B-full-bleed.png`). Logo-blue gradient over the whole window, inverted logo, large light name, version below, credit bottom-left, status bottom-right. Most "splash"-like, strongest contrast to the login dialog that follows.
- **C: Over the app** (`C-over-app.png`, then `C-then-login.png`). The blurred, empty app layout behind a dialog-sized panel with logo, name, version, bar and credit; it hands over to the login dialog at the same place, so the change looks like one dialog replacing the other. Needs the layout skeleton in `index.html` (it already is there) and no extra colours.

Decision (Christian, 2026-12-12): concept C. The window does not jump between a branded page and the app, and the panel hands over to the login dialog at the same place. The credit takes two lines: "Designed by … · Written by Claude", then "Public domain (CC0)".

