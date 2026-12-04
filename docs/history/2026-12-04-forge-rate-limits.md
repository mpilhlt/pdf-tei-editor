# GitHub rate limits on permalink lookups

The dev instance logged `429 Too Many Requests` for `api.github.com/repos/mpilhlt/fossil/commits/main` with a traceback from `resolve_forge_permalink()`.

## Cause

Forge API calls were unauthenticated (60 requests per hour per IP). Since the branch-head TTL was lowered to 120 s, an active session needs up to 30 head lookups per hour per repository and branch, plus up to 30 commit listings per guide file (also cached for 120 s per branch), plus default-branch lookups. That reaches the limit alone; plugin discovery shares it. After a 429 nothing was cached, so every following request was sent again and failed, and the cached SHA was ignored once older than 120 s.

## Changes

- `_forge_get()` in `git_forge_adapters.py`: sends `GITHUB_TOKEN` (the variable the plugin manager already reads) to api.github.com. Recognizes 429 and GitHub's 403 with `X-RateLimit-Remaining: 0`, stores the pause end (`Retry-After`, else the rate-limit reset, else 60 s, at most 1 h) in the cache directory under `{origin}/_rate_limited_until`, and sends no request to that host until then. Warns once when the limit is hit.
- `_cached_or_fetched()`: branch heads and default branches fall back to the last cached value, regardless of age, on any request failure.
- File commit listings are cached by branch head SHA instead of branch name, so they are refetched only after the branch moved. The 120 s freshness of branch heads is unchanged.
- `resolve_forge_permalink()` logs request failures as one line without traceback (info level for rate-limit pauses, which `_forge_get()` already warned about); `find_synced_human_commit()` likewise for all request errors.
