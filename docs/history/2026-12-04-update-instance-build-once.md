# Update script builds once

`scripts/deploy/update-instance.sh` ran the full frontend build twice: once in `npm install` (`postinstall` runs `npm run build`) and again as an explicit `npm run build`. The explicit call is removed. `npm install` still runs `prepare` (`husky && npm run generate`), which repeats four quick generate steps; this is left as is.

The wait loop prints "Waiting for server to start..." once and calls `curl -sf`, so refused connections during startup are no longer printed. An error is reported only when the server does not answer `/health` within `--timeout` seconds or the service fails.

The "403 Admin access required" when switching on maintenance mode is not a script bug: the token login succeeded, but `API_TOKEN` in `.env` belongs to a user without the `admin` role. The warning now says so.
