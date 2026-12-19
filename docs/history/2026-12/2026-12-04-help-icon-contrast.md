# Help icon contrast (issue #1019)

## Problem

The floating help icon (question mark in the bottom right corner, opens the annotation guide and the user manual) was barely visible: on one user's laptop only its drop shadow could be seen. The icon had no color of its own (it inherited the body text color) and a resting opacity of 0.3, which renders black as a light grey (`#b3b3b3`, about 2:1 contrast against the white editor). On displays with low contrast or high brightness that grey fades into the background, while the blurred shadow stays visible.

Emulating `prefers-color-scheme: dark`, forced colors and Chrome's auto dark mode in Playwright did not show a theme-specific cause: the app pins `color-scheme: light`, and in the emulated dark/forced modes the icon stays as faint as in light mode. The contrast was too low in every mode.

## Fix

`app/src/templates/help-widget.html`:

- The icon gets an explicit color (`--sl-color-neutral-600`) on a white disc, so it stays legible over editor text and any background, at a resting opacity of 0.85.
- Hover turns it into the primary color at full opacity.
- In forced colors mode (Windows contrast themes) it uses the system colors `CanvasText` on `Canvas`.
