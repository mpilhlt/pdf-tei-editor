# CI/CD Pipeline

## Overview

The project uses GitHub Actions for continuous integration and deployment. The pipeline ensures all tests pass before creating releases or publishing Docker images.

## Workflows

### Tests Workflow ([.github/workflows/pr-tests.yml](../../.github/workflows/pr-tests.yml))

**Triggers:**

- Pull requests to `main` or `devel` branches
- Pushes to `main` or `devel`: only the two image build jobs run, to store the image layers in the cache of that branch
- Called by other workflows via `workflow_call`

**Jobs:**

| Job | What it does | Runs on |
| --- | --- | --- |
| `build` | Builds the CI image (`target: ci`) with all plugins and stores its layers in the GitHub Actions cache (scope `buildkit-ci`) | all events |
| `build-core` | The same with `fastapi_app/plugins/` emptied (scope `buildkit-ci-core`) | all events |
| `unit-api` | JavaScript and Python unit tests and API tests in the CI image with all plugins (`smart-test-runner.js --all --suites js,py,api`); checks that `docs/development/frontend-layout.md` is up to date (`generate-layout-doc.js --check`) | PRs, `workflow_call` |
| `e2e` (4 shards) | One quarter of the E2E suite each, in the CI image with all plugins (`smart-test-runner.js --all --suites e2e --shard N/4`) | PRs, `workflow_call` |
| `core-unit-api` | Unit and API tests without plugins, natively on the runner | PRs |
| `core-e2e` (4 shards) | One quarter of the E2E suite each, in the CI image without plugins (`e2e-runner.js --shard N/4`) | PRs |
| `isolation` | The CI image with every removable frontend plugin deleted before the build (build argument `REMOVE_PLUGINS=--all`, cache scope `buildkit-ci-isolation`): build with the boundary check, JS unit tests, the E2E specs in `tests/e2e/tests` (see [Verifying isolation](plugin-isolation.md#verifying-isolation)) | PRs |
| `test` | Fails if any of the jobs above failed and comments the result on the PR. The `main` ruleset requires this check | PRs, `workflow_call` |
| `release-preview` | semantic-release dry run, see below | PRs to `main` |

PRs into `devel` run the same suites as `devel -> main` PRs, so that the release PR does not fail on changes that already landed on `devel`. Locally, code assistants run only the tests for changed code (`npm run test:changed`, see [CLAUDE.md](../../CLAUDE.md)).

**E2E shards**: each shard job starts its own container, with its own server, database and fixtures, so shards share no state. Playwright splits the suite by file (`--shard`; `playwright.config.js` turns `fullyParallel` off when `E2E_SHARD` is set), so the tests of a file keep running in order, with one worker. Playwright balances the shards by the number of tests, not by their duration.

**Image cache**: GitHub Actions caches written by a PR are visible only to that PR, so the first run of a PR builds from the cache of its base branch, which the push builds of `devel` and `main` keep current. The test jobs load the image from the cache that the build jobs of the same run have written.

**Parallel Python unit tests**: `tests/unit-test-runner.py --jobs N` splits the test files over N processes, each with its own temporary directory. The smart test runner uses up to 4 processes (not in TAP mode), `npm run test:unit:fastapi` uses 4.

**With all plugins**: the CI image installs the first-party plugins from [pte-plugins](https://github.com/mpilhlt/pte-plugins) with `uv sync --all-extras` (versions pinned in `uv.lock`), so the suites also check that the plugins still load. The plugins' own tests run in the CI of that repository, against core's `devel` branch.

**Core without plugins**: on every PR, the unit, API and E2E suites also run with `fastapi_app/plugins/` emptied, so that core cannot start depending on a plugin again; only the fixture plugins in `tests/fixtures/plugins/` are loaded. The unit test `tests/unit/fastapi/test_core_plugin_independence.py` additionally fails if core code imports a plugin, calls its routes or refers to its files.

**Frontend layout reference**: the CI image builds without the `layout` step (`build.js --skip=layout`), so that `unit-api` can compare the committed `docs/development/frontend-layout.md` with the one generated from the image's build manifest. If it fails, run `npm run build` and commit the document.

### Isolation Workflow ([.github/workflows/isolation-nightly.yml](../../.github/workflows/isolation-nightly.yml))

**Triggers:** every night (`schedule`) and `workflow_dispatch`. It tests `devel`. Scheduled workflows only run from the default branch, so changes take effect after the next `devel -> main` merge.

**Jobs:** `list` builds the CI image (cache scope `buildkit-ci`) and lists the removable plugins with `scripts/build/remove-plugins.js --list`; `remove-one` builds the image once per removable plugin with only that plugin deleted (`REMOVE_PLUGINS=<name>`) and runs the JS unit tests, 8 at a time. A failure means that the code left after removing that plugin depends on it, which the PR job, which removes all removable plugins at once, cannot see when another plugin hides it.

### Release Workflow ([.github/workflows/release.yml](../../.github/workflows/release.yml))

**Trigger:**

- `push` to `main` (i.e. a merged `devel -> main` PR), `push` to `beta` (prerelease
  channel, see [Prereleases (beta channel)](#prereleases-beta-channel)), or manual
  `workflow_dispatch`.
- On `main`, the `release` job (and with it every other job) is skipped unless the
  repository variable `RELEASE_FROM_MAIN` is `true`, see
  [Blocking releases from main](#blocking-releases-from-main).

**Behavior:**

- Runs [`semantic-release`](https://github.com/semantic-release/semantic-release)
  with the config in [.releaserc.json](../../.releaserc.json).
- `semantic-release` inspects Conventional Commit messages since the last
  `v*` tag and decides the bump: `fix:` -> patch, `feat:` -> minor,
  `feat!:` / `BREAKING CHANGE:` -> major.
- If a release is warranted it:
  1. Updates `CHANGELOG.md` (`@semantic-release/changelog`).
  2. Bumps `package.json` version (`@semantic-release/npm`, `npmPublish: false`).
  3. Commits `chore(release): X.Y.Z [skip ci]` to `main` and pushes it
     (`@semantic-release/git`).
  4. Creates the `vX.Y.Z` git tag and the GitHub Release with generated notes
     (`@semantic-release/github`).
- If no commit since the last tag changes the version, nothing is published and
  the workflow ends cleanly.
- A release is detected by comparing `HEAD` before and after the
  `semantic-release` run; the job exposes outputs `published`, `version`, and
  `release_sha`.

**Downstream jobs (only when a release was published):**

1. `docker` - reusable call to `docker-image.yml`, building the release commit
   (`release_sha`) and pushing `X.Y.Z` + `latest` (a prerelease pushes only
   `X.Y.Z-beta.N`). The `release` job's `prerelease` output (version contains a
   hyphen) controls this.
2. `release-notes-footer` - appends `docker pull` instructions and the Docker Hub
   link to the GitHub Release notes (runs only if `docker` succeeded; idempotent;
   no `latest` line for prereleases).
3. `back-merge` - opens a PR from the released branch (`main` or `beta`) into
   `devel` so `devel` picks up the
   `package.json` / `CHANGELOG.md` release commit. It attempts an immediate merge,
   falling back to auto-merge and then to leaving the PR open. Depends only on the
   `release` job, so a Docker build failure never blocks branch reconciliation.
   On either merge path, `--delete-branch` removes the `chore/back-merge-vX.Y.Z`
   branch from `origin` once merged; a PR left open for manual merge keeps its
   branch until that merge happens.

**Requirements:**

- `devel -> main` PRs MUST be merged as a **merge commit** (never squashed), so
  `semantic-release` sees every `feat:` / `fix:` individually. The `main` ruleset
  enforces this by allowing only merge and rebase merges.
- `semantic-release` pushes the `chore(release)` commit + tag to the
  ruleset-protected `main` using the `release-bot` **write deploy key**
  (`ssh-key:` checkout, secret `RELEASE_DEPLOY_KEY`), which is on the ruleset's
  bypass list (see [semantic-release-setup.md](semantic-release-setup.md)).
- `[skip ci]` in the release commit prevents `release.yml` re-triggering itself.

**Note:** Tests are NOT re-run here - the required checks on the merged PR
validated the identical tree.

### Docker Image Workflow ([.github/workflows/docker-image.yml](../../.github/workflows/docker-image.yml))

**Trigger:**

- `workflow_call` only, from `release.yml`'s `docker` job.

**Inputs:**

| Input | Meaning |
| --- | --- |
| `version` | Image tag without leading `v` (e.g. `1.2.3`), from the `semantic-release` output. |
| `ref` | The release commit SHA to build (contains the bumped `package.json`). |
| `prerelease` | `true` for a prerelease: push only the version tags, not `latest` / `demo`. Default `false`. |

**Steps:**

1. Free disk space on the runner.
2. Checkout `inputs.ref`.
3. Build the `production` target and push `cboulanger/pdf-tei-editor:<version>`
   and `:latest` to Docker Hub (`:latest` not for prereleases).
4. Build the `demo` target (always with all plugins) and push
   `cboulanger/pdf-tei-editor:<version>-demo` and `:demo` (`:demo` not for
   prereleases).

### Plugin Pin Bump Workflow ([.github/workflows/merge-plugin-bumps.yml](../../.github/workflows/merge-plugin-bumps.yml))

The `[tool.uv.sources]` pins of the first-party plugins in `pyproject.toml` move automatically. After every run of [pte-plugins](https://github.com/mpilhlt/pte-plugins)' release workflow that released at least one plugin, its `bump-core` job moves **all** pins to the last release commit of that run, relocks `uv.lock`, pushes the branch `bump/pte-plugins-<run-id>` and opens a PR against `devel`. All pins move together because plugins that depend on each other (e.g. `metadata-extraction` on `grobid`) declare `{ workspace = true }` sources: a plugin installed from a git subdirectory resolves its sibling plugins from the same commit, so two coupled plugins with different pins cannot be locked.

The PR is opened with a fine-grained personal access token (secret `PDF_TEI_EDITOR_BUMP_TOKEN` in pte-plugins, scoped to this repository with Contents and Pull requests read/write), so that it triggers the Tests workflow; PRs opened with a `GITHUB_TOKEN` trigger no workflows. Since `pyproject.toml` and `uv.lock` select the whole suite (see [Test Filtering](#test-filtering)), the PR runs all tests with all plugins installed.

**Trigger:** `workflow_run` of the Tests workflow, completed.

**Behavior:** if the run succeeded for a PR from a `bump/pte-plugins-*` branch of this repository into `devel`, and the PR still points at the tested commit and only changes `pyproject.toml` and `uv.lock`, it is squash-merged with the fine-grained personal access token in the secret `PLUGIN_BUMP_MERGE_TOKEN` (Contents and Pull requests read/write on this repository), or with the `GITHUB_TOKEN` if the secret is not set. With the `GITHUB_TOKEN`, the push to `devel` is made by `github-actions[bot]`, and the Tests run of an open release PR from `devel` waits for a maintainer to approve it. `devel` has no required status checks, so `gh pr merge --auto` would merge it untested. A failing PR stays open: it means core and the latest plugin releases are incompatible.

**Note:** `workflow_run` only fires for workflow files on the default branch, so changes to this workflow take effect after the next `devel -> main` merge.

### Documentation Workflow ([.github/workflows/pages.yml](../../.github/workflows/pages.yml))

**Trigger:**

- Push to `main` that changes `docs/**` or the workflow itself.
- `workflow_dispatch` (manual run).

**Steps:**

1. Install Ruby and the gems from `docs/Gemfile` (Jekyll 4, the Primer theme and the plugins GitHub Pages uses by default).
2. Build `docs/` with `docs/_config.yml` and the Pages base path.
3. Upload the site and deploy it with `actions/deploy-pages`.

**Requirements:** Settings > Pages > Build and deployment > Source must be "GitHub Actions". With "Deploy from a branch", GitHub runs its built-in "pages build and deployment" instead, which uses Jekyll 3.

**Why not the built-in Pages build:** Jekyll 3 parses every Markdown file as a Liquid template and cannot switch that off. The docs contain JSDoc types such as `{{page: number}|null}`, which abort the build, and GitHub Actions expressions such as `${{ github.ref }}`, which Liquid silently replaces with an empty string. `docs/_config.yml` sets `render_with_liquid: false` for all pages, which needs Jekyll 4. Do not use Liquid in the docs.

## Execution Flow

### For Releases

```mermaid
graph TD
    A[Open PR: devel -> main] --> B[pr-tests.yml: full test suite]
    B --> C[release-preview job comments pending version]
    C --> D{Reviewer merges as a MERGE COMMIT}
    D --> E[push to main triggers release.yml]
    E --> F[semantic-release: analyse commits]
    F --> G{Version bump needed?}
    G -->|No| H[Stop - nothing published]
    G -->|Yes| I[Update CHANGELOG.md + package.json]
    I --> J["Commit chore(release) to main + tag vX.Y.Z"]
    J --> K[Create GitHub Release]
    K --> L[docker job: build release commit, push X.Y.Z + latest]
    L --> M[release-notes-footer: append docker pull info]
    K --> N[back-merge: PR main -> devel, immediate merge]
```

**Process:**

1. On `devel`, land work with Conventional Commit messages.
2. Open a `devel -> main` PR. `pr-tests.yml` runs the suite and comments the
   pending release version.
3. Merge the PR **as a merge commit** once checks pass.
4. `release.yml` runs `semantic-release`, which publishes the release and tag.
5. The Docker image is built and pushed; release notes get the `docker pull`
   footer.
6. Merge the automated `main -> devel` back-merge PR.

### Prereleases (beta channel)

[.releaserc.json](../../.releaserc.json) declares `beta` as a prerelease branch. A
release from `beta` is versioned `X.Y.Z-beta.N` (SemVer; semantic-release cannot
produce other formats such as `1.0.0beta1`), tagged `vX.Y.Z-beta.N` and published as
a GitHub prerelease. Use it to test a breaking release before it reaches `main`.

1. `beta` exists on `origin` (created from `main` at `v0.101.0`). Bring it up to
   date with `main` first if `main` has moved on: open a `main -> beta` PR.
2. Open a `devel -> beta` PR that contains a breaking commit (`feat!:` or a
   `BREAKING CHANGE:` footer); merge it as a merge commit.
   `pr-tests.yml` runs on PRs into `beta`, but the `release-preview` comment is only
   made for PRs into `main` (its `--branches` override would treat `beta` as a
   regular release branch and show the wrong version). With no breaking commit,
   semantic-release computes the next minor/patch version with a `-beta.N` suffix.
3. `release.yml` publishes `vX.Y.Z-beta.1`, pushes the Docker images
   `X.Y.Z-beta.1` and `X.Y.Z-beta.1-demo` (not `latest` / `demo`) and back-merges
   `beta` into `devel`. Further merges into `beta` publish `-beta.2`, `-beta.3`, ...
4. To release the final version, unblock releases from `main` (see
   [Blocking releases from main](#blocking-releases-from-main)), open a
   `beta -> main` PR and merge it as a merge commit: `main` publishes `vX.Y.Z`. Keep `beta` for the next breaking release;
   the ruleset blocks deleting and force-pushing it. Before the next beta, a
   `main -> beta` PR brings it up to date (a fast-forward, since `main` then
   contains `beta`).

Right after a prerelease, the head of `beta` is the `chore(release): ... [skip ci]`
commit. GitHub then does not start `pr-tests.yml` for a `beta -> main` PR, and the
required `test` check never appears. The `main` ruleset also requires the PR branch to
be up to date with `main`, which usually has merge commits that `beta` lacks. Open the
PR from a helper branch instead, which merges `main` and adds an empty commit (so that
the checks start even if there was nothing to merge):

```bash
git fetch origin
git switch -c chore/beta-to-main origin/beta
git merge --no-edit origin/main
git commit --allow-empty -m "chore: run the checks for beta -> main"
git push -u origin chore/beta-to-main
gh pr create --base main
```

While a beta is open and releases from `main` are not blocked, do not merge
`devel -> main` once `devel` contains the breaking commits: `main` would publish
`X.Y.Z` early. Non-breaking hotfixes to `main` are fine.

#### Blocking releases from main

`main` publishes only while the repository variable `RELEASE_FROM_MAIN` is `true`.
Unset or with any other value, pushes to `main` publish nothing (no tag, GitHub
Release, Docker image or back-merge), so a `beta -> main` PR can bring `main` to the
state of the beta without releasing the final version. `beta` is not affected.

```bash
# Unblock, then publish what is already on main (or merge the next PR into main)
gh variable set RELEASE_FROM_MAIN --body true
gh workflow run release.yml --ref main

# Block again
gh variable set RELEASE_FROM_MAIN --body false
```

`beta` is protected by the repository ruleset `beta`, a copy of the `main` ruleset:
changes only through a PR (merge or rebase, no squash), the `test` check required
(strict), no deletion or force push, and deploy keys on the bypass list so that
`release.yml` can push the release commit and tag (see
[semantic-release-setup.md](semantic-release-setup.md)).

To preview a beta version locally, check out `beta` and run
`GH_TOKEN=$(gh auth token) npx semantic-release --dry-run --no-ci` (no
`--branches` override, so the prerelease config applies).

### For Pull Requests

```mermaid
graph TD
    A[PR Created/Updated] --> B[build: CI image with plugins]
    A --> C[build-core: CI image without plugins]
    A --> F[core-unit-api: unit + API tests without plugins]
    A --> I[isolation: removable frontend plugins deleted]
    B --> D[unit-api: unit + API tests with plugins]
    B --> E[e2e: 4 shards with plugins]
    C --> G[core-e2e: 4 shards without plugins]
    D --> H[test: check results, comment on PR]
    E --> H
    F --> H
    G --> H
    I --> H
```

1. `build` and `build-core` build the CI images from the layer cache
2. The unit/API jobs, the 8 E2E shard jobs and the isolation job run in parallel
3. `test` fails if any of them failed and comments on the PR with the result

### For Branch Pushes (to `main` or `beta`)

Every push to `main` or `beta` triggers `release.yml`, which runs `semantic-release`
(on `main` only if releases are [not blocked](#blocking-releases-from-main)).
If no commit since the last tag bumps the version, the run is a no-op.
`main` is only ever updated by:

1. Merged `devel -> main` PRs (validated by `pr-tests.yml`), merged as merge commits.
2. The `chore(release)` commit that `semantic-release` itself pushes.

## Test Filtering

CI runs all tests. The smart filtering of [tests/smart-test-runner.js](../../tests/smart-test-runner.js) (`npm run test:changed`) is for local runs:

- **Changed file analysis**: Uses `git diff` to identify modified files, or takes them as arguments
- **Test mapping**: maps files to the tests that cover them
- **Always-run tests**: tests annotated with `@testCovers *` run for any change
- **Dependency changes**: a change to `pyproject.toml` or `uv.lock` selects all tests, since it can break any part of the app but matches no import

## Key Configuration

### Concurrency

- PRs: `tests-${{ github.event.pull_request.number }}`
- Pushes to `devel`/`main` and `workflow_call` invocations: `tests-${{ github.ref }}`
- Prevents duplicate runs, cancels in-progress runs

### Timeouts

- Build, unit/API and E2E shard jobs: 30 minutes maximum each
- `isolation`: 45 minutes

### Caching

- Docker layer caching (GitHub Actions cache, scopes `buildkit-ci`, `buildkit-ci-core` and `buildkit-ci-isolation`, see Tests Workflow above)

### Secrets Required

- `DOCKERHUB_USERNAME`: Docker Hub username
- `DOCKERHUB_TOKEN`: Docker Hub access token
- `GITHUB_TOKEN`: Automatically provided by GitHub Actions (used for creating releases)
- `PLUGIN_BUMP_MERGE_TOKEN`: fine-grained PAT that merges the plugin pin bump PRs, see [Plugin Pin Bump Workflow](#plugin-pin-bump-workflow-githubworkflowsmerge-plugin-bumpsyml)
- `PDF_TEI_EDITOR_BUMP_TOKEN` (in pte-plugins, not here): fine-grained PAT that opens the plugin pin bump PRs, see [Plugin Pin Bump Workflow](#plugin-pin-bump-workflow-githubworkflowsmerge-plugin-bumpsyml)
- No `NPM_TOKEN` is needed - `@semantic-release/npm` runs with `npmPublish: false`.
- The `npm` package that `@semantic-release/npm` depends on is replaced through `overrides` in `package.json` with an alias of `@semantic-release/error`, a small package without an executable. Its bundled copies of `tar`, `glob` and `minimatch` had open security advisories, and overrides do not reach bundled packages. The plugin only calls `npm version`, for which it falls back to the npm on the `PATH` (the one shipped with Node.js). Remove the override when a published `npm` bundles patched versions, or if `npmPublish` is ever enabled.

## Modifying the CI Pipeline

### Before Making Changes

1. **Read this document** to understand current pipeline structure
2. **Test locally** using the npm scripts that mirror CI behavior:
   - `npm run test:changed` - Runs the tests for changed files
   - `npm run test:container` - Builds the `ci` image and runs the smart test runner in it (`-- --all` for all tests)
3. **Consider impact** on release and deployment workflows

### Common Modifications

**Adding a new test type:**

1. Update [tests/smart-test-runner.js](../../tests/smart-test-runner.js) with file patterns
2. Add to appropriate test command in package.json
3. Test workflow will automatically pick it up

**Changing test strategy:**

1. Modify the jobs in pr-tests.yml (and keep the `test` job, which the `main` ruleset requires, depending on all test jobs)
2. Update this documentation with new logic
3. Test with various file change scenarios

**Updating Docker build:**

1. Modify docker-image.yml build step
2. Consider whether tests should run before/after
3. Update Dockerfile if needed

**Modifying the release process:**

1. Edit [.releaserc.json](../../.releaserc.json) - the plugin chain and rules.
2. Preview effects with `GH_TOKEN=$(gh auth token) npx semantic-release --dry-run --no-ci --branches "$(git branch --show-current)"`.
3. Update this document.

### Testing Workflow Changes

**Local validation:**

```bash
# Check which tests the smart test runner selects
npm run test:changed -- --names-only app/src/app.js
npm run test:changed -- --names-only tests/e2e/tests/auth-workflow.spec.js
```

**Safe deployment:**

1. Create a feature branch
2. Open PR to see test workflow in action
3. For release-flow changes, run `GH_TOKEN=$(gh auth token) npx semantic-release --dry-run --no-ci --branches "$(git branch --show-current)"` locally
4. Verify in GitHub Actions UI before merging

## Troubleshooting

### No release created after merging a devel -> main PR

- Check the commit types since the last `v*` tag: only `feat:`, `fix:`, and
  `BREAKING CHANGE:` bump the version. A PR of only `chore:` / `docs:` / `test:` /
  `ci:` / `refactor:` commits publishes nothing - this is expected.
- Confirm the PR was merged as a **merge commit**, not squashed. A squash collapses
  all commit messages into one subject and hides the `feat:` / `fix:` types.
- Read the `release` job log: `semantic-release` prints the analysis and its
  decision.

### semantic-release push to main rejected

- The `release-bot` deploy key (secret `RELEASE_DEPLOY_KEY`) must have write
  access and be on the bypass list of the `main` ruleset.
  See [semantic-release-setup.md](semantic-release-setup.md).

### Back-merge PR has conflicts

- The `back-merge` job leaves the PR open. Resolve `main -> devel` conflicts
  manually and merge it (as a merge commit).

### Docker build failing

- Check Docker Hub credentials in repository secrets
- Verify Dockerfile builds locally: `docker build -t test .`
- Check disk space (workflow clears space automatically)
- Ensure release workflow completed successfully

### Tests not running on PR

- Verify PR targets `main` or `devel` branch
- Check GitHub Actions logs for trigger events

### Smart test runner issues

- Test locally: `npm run test:changed -- --names-only <files>`
- Check file patterns in tests/smart-test-runner.js
- Verify changed files are correctly detected in workflow logs
