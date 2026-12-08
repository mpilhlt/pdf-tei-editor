# Contributing Guide

This guide covers best practices for contributing to the PDF-TEI Editor project.

## Commit Messages

Use conventional commit format for clear, structured commit history:

```text
<type>: <description>

[optional body]

[optional footer]
```

### Commit Types

- **feat**: New feature
- **fix**: Bug fix
- **docs**: Documentation changes
- **refactor**: Code restructuring without behavior change
- **test**: Adding or updating tests
- **chore**: Maintenance tasks (dependencies, tooling, etc.)
- **style**, **perf**, **build**, **ci**, **revert**: also accepted

The `commit-msg` hook (`.husky/commit-msg.py`, installed by `npm install`) rejects other formats on the `devel` branch. Feature branch PRs into `devel` are squash-merged, so the PR title must follow the format as well.

### Guidelines

- **Use present tense**: "Add feature" not "Added feature"
- **Be concise**: Keep subject line under 72 characters
- **Describe why, not what**: The diff shows what changed; explain the reason
- **Reference issues**: Use `#123` or `fixes #123` in the footer
- **Scope (optional)**: Add scope in parentheses: `feat(api): add user endpoint`

### Examples

```text
feat: add XML validation on save

Validates TEI documents against schema before saving to prevent
corrupt data in the database.

Closes #142
```

```text
fix: correct viewport scaling on mobile devices
```

```text
refactor(plugins): extract common state update logic
```

```text
docs: update installation instructions for Python 3.13
```

```text
test: add E2E test for document export
```

### Chore Commits

Only `feat:`, `fix:`, `perf:` and breaking changes appear in the release notes. Use `chore:` for:

- Dependency updates
- Build configuration
- Development tooling
- Code formatting
- Minor cleanup

```text
chore: update dependencies
chore(deps): bump fastapi to 0.109.0
chore: configure ESLint rule for imports
```

### Breaking Changes

For breaking changes, add `BREAKING CHANGE:` in the footer:

```text
feat: migrate to FastAPI backend

BREAKING CHANGE: API endpoints now use /api/v1 prefix instead of /api.
Update client code to use new paths.
```

## Code Quality

### Before Committing

1. Run tests for changed files: `npm run test:changed` (uncommitted changes) or `npm run test:changed -- $(git diff --name-only origin/devel...HEAD)` (the whole branch)
2. Ensure working directory is clean (no untracked debug files)
3. Follow [Coding Standards](../code-assistant/coding-standards.md)

### JSDoc Requirements

All exported functions, classes, and methods must have comprehensive JSDoc comments:

```javascript
/**
 * Validates TEI document against schema
 * @param {string} documentId - Document identifier
 * @param {Object} options - Validation options
 * @param {boolean} options.strict - Enable strict validation
 * @returns {Promise<ValidationResult>} Validation result with errors
 * @throws {ValidationError} If document not found
 */
async function validateDocument(documentId, options = {}) {
  // Implementation
}
```

See [Coding Standards](../code-assistant/coding-standards.md) for complete requirements.

## Branch Workflow

### Development Branches

- **`devel`** - Main development branch. All development work happens here.
- **`main`** - Stable release branch. Only receives merges from `devel` after releases.
- **Feature branches** - Created from `devel`, merged back to `devel`.

### Working with Branches

1. **Create feature branch from `devel`**

   ```bash
   git checkout devel
   git pull origin devel
   git checkout -b feature/my-feature
   ```

2. **Make changes and commit**

   ```bash
   git add .
   git commit -m "feat: add new feature"
   ```

3. **Keep branch updated with `devel`**

   ```bash
   git checkout devel
   git pull origin devel
   git checkout feature/my-feature
   git merge devel
   ```

4. **Push and create PR targeting `devel`**

   ```bash
   git push origin feature/my-feature
   # Create PR with base branch: devel
   ```

### Important Rules

- **ALWAYS target `devel` for PRs**, never `main`
- **NEVER commit directly to `main`**
- `main` only receives merges from `devel` after releases
- Feature branches must be up to date with `devel` before merging

## Pull Requests

### Creating a PR

1. Create feature branch from `devel` (see Branch Workflow above)
2. Ensure commits follow conventional format
3. Update relevant documentation
4. Add tests for new features
5. Run the tests for the branch's changes (see [Running Tests](#running-tests)); CI runs all suites on the PR
6. Push branch and create PR **targeting `devel`**
7. Write clear PR description explaining changes

### PR Description Template

```markdown
## Summary

Brief description of what this PR does.

## Changes

- List key changes
- Organized by type if multiple

## Testing

- [ ] Unit tests added/updated
- [ ] API tests added/updated
- [ ] E2E tests added/updated
- [ ] Manual testing completed

## Related Issues

Closes #123
```

## Testing

### Test Requirements

- **New features**: Add unit tests and E2E tests
- **Bug fixes**: Add regression test
- **Refactoring**: Ensure existing tests pass

### Running Tests

```bash
# Quick check for changed files
npm run test:changed

# Full test suite (about 20 minutes; CI runs it on every PR)
npm run test:all

# Specific test types
npm run test:unit:js
npm run test:unit:fastapi
npm run test:api
npm run test:e2e
```

See [Testing Guide](testing.md) for comprehensive testing documentation.

## Code Review

### For Authors

- Keep PRs focused and reasonably sized
- Respond to feedback promptly
- Update documentation as needed
- Ensure CI passes before requesting review

### For Reviewers

- Check code follows project conventions
- Verify tests are comprehensive
- Ensure documentation is updated
- Test functionality locally when needed

## Release Process

Releases are fully automated by
[`semantic-release`](https://github.com/semantic-release/semantic-release).
There is no manual version bump and no release script.

### How to cut a release

1. Ensure `devel` is green and the changes you want to ship are merged into it,
   each with a Conventional Commit message.
2. Open a PR from `devel` to `main`.
   - `pr-tests.yml` runs all test suites (see [CI/CD Pipeline](ci-cd-pipeline.md)).
   - A `release-preview` comment shows the version that merging will publish
     (from `semantic-release --dry-run`).
3. When checks pass, **merge the PR as a merge commit — never squash.**
   Squashing hides the individual `feat:` / `fix:` commit types and breaks
   version inference.
4. `release.yml` then, on `main`:
   - runs `semantic-release`: updates `CHANGELOG.md`, bumps `package.json`,
     commits `chore(release): X.Y.Z` to `main`, tags `vX.Y.Z`, creates the
     GitHub Release;
   - builds and pushes the Docker image (`X.Y.Z` + `latest`);
   - opens an auto-merge `main -> devel` back-merge PR.
5. Merge the back-merge PR so `devel` picks up the release commit.

### What determines the version

| Commit type on `devel` | Effect |
| --- | --- |
| `fix:` | patch (`0.0.X`) |
| `feat:` | minor (`0.X.0`) |
| `feat!:` or a `BREAKING CHANGE:` footer | major (`X.0.0`) |
| `chore:`, `docs:`, `style:`, `refactor:`, `perf:`, `test:`, `ci:`, `build:` | no release on their own |

A `devel -> main` PR containing only non-releasing commits publishes nothing -
that is expected.

### One-time setup

See [semantic-release-setup.md](semantic-release-setup.md).

## Documentation

### When to Update

- **New features**: Add to relevant docs, update API reference if backend
- **Bug fixes**: Update if documentation was incorrect
- **Breaking changes**: Update all affected documentation
- **Configuration changes**: Update [Configuration](configuration.md)

### Documentation Structure

```text
docs/
├── code-assistant/      # Concise guides for AI assistants
├── development/         # Developer documentation (you are here)
├── user-manual/         # End-user documentation
├── api/                 # Generated API documentation (npm run docs:generate)
├── history/             # Completed plans and historical documents
└── images/              # Shared images
```

### Documentation Guidelines

- Keep code examples up to date
- Link to related documentation
- Use markdown formatting consistently
- Refer to code by file path and function name; line numbers go stale

## Getting Help

- Check [Architecture Overview](architecture.md) for system understanding
- Review [Testing Guide](testing.md) for test-related questions
- See [API Reference](api-reference.md) for endpoint details
- Consult [Plugin System](plugin-system.md) for plugin development

## License

By contributing, you agree that your contributions will be licensed under the project's license.
