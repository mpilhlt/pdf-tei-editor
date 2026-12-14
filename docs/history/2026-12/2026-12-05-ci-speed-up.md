# CI speed-up: sharded E2E, parallel Python unit tests, app-ready login

## Problem

PR runs of `pr-tests.yml` took 30–40 min. Breakdown of 15 green runs (2026-12-04/05):

| Step (job `test`) | Time |
| --- | --- |
| Docker image build | 2–12 min (first run of every PR built cold: PR caches are invisible to other PRs, and no run wrote a cache for `devel`) |
| JS unit tests | 1 min |
| Python unit tests (one process) | 3.5 min |
| API tests | 1 min |
| E2E, 190 tests, one worker | 22 min |

`core-without-plugins` ran in parallel (~30 min, E2E 20 min). No single slow test: ~7 s per E2E test, with a fixed 2 s sleep after every login.

## Changes

- `pr-tests.yml`: build jobs for the image with and without plugins write the layer cache; unit/API job and 4 E2E shard jobs per setup load the image from it; `test` aggregates all results (the `main` ruleset requires this check) and comments on the PR. Pushes to `devel`/`main` run only the build jobs, so that PRs start from a warm cache.
- `tests/e2e-runner.js --shard N/M` and `tests/smart-test-runner.js --suites ... --shard N/M`. Sharded runs split by file (`fullyParallel` off via `E2E_SHARD`), each shard on its own server.
- `tests/unit-test-runner.py --jobs N`: test files split over N processes (by file size), each with its own `TMPDIR` (a schema validator test compares the temp directory before/after). Local: 147 s → 47 s.
- `performLogin()` waits for `body[data-app-ready]` (set after startup and after a re-login, removed on logout) instead of sleeping 2 s. The marker is set right after `ep.ready`; waiting for the background validation as well does not work, since `validateXml()` never settles without a document.

Shard balance (playwright balances by test count, durations from the CI log): about 430/375/374/136 s for 4 shards.
