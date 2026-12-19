# Login dialog: password manager autofill (#1179)

Password managers often did not find the login fields. The fields were Shoelace `<sl-input>` elements, whose real `<input>` elements live in shadow DOM, without `autocomplete` attributes and outside a `<form>`. The dialog is created and opened only after all plugins and server extensions are loaded, so a password manager that scans the page early finds no fields, which matches "sometimes works".

Change:

- `login-dialog.html`: a native `<form>` with `<input name="username" autocomplete="username">` and `<input name="password" type="password" autocomplete="current-password">`, labels with `for`, and a visually hidden submit button so that Enter submits the form.
- `login-dialog.css`: the inputs and labels styled with Shoelace variables like a medium `<sl-input>` with the label style of `app/src/css/forms.css`. Before/after screenshots show no visible difference.
- `plugin.js`: the login runs on the form's `submit` event; the footer `<sl-button>` calls `requestSubmit()`. Enter in the username field moves to an empty password field, otherwise it submits.
- E2E: `auth-workflow.spec.js` checks the native fields and their `autocomplete` values and uses real key presses for the Enter test.

`ui.loginDialog.username` / `.password` keep their `value` API, so the login helpers of the tests are unchanged.
