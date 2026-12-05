# Inference Usage Plugin

Shows the usage of LLM inference that core records for every completion call (see [Usage recording](../../../docs/development/llm-registry.md#usage-recording)): requests, failed requests, images and tokens per provider, model and mode, for the current month, the current year or in total, and the last rate-limit information.

The frontend extension adds **Inference usage** to the user menu, below **Access Tokens**. It is shown once the user has sent requests, and always to admins. It opens the page `static/view.html` in the plugin dialog.

Users see their own usage, and the rate-limit information of the models they used in the period: for shared keys per provider and model (the same for every user), for their own keys their own. Admins can select a user, or **All users** for the total and all rate-limit information.

## Routes

| Route | Description |
| --- | --- |
| `GET /api/plugins/inference-usage/summary` | `{has_usage, is_admin}` of the current user |
| `GET /api/plugins/inference-usage/usage?period=month\|year\|total&user=<username>\|*` | `{period, since, user, users, rows, rate_limits}`; `user` other than oneself requires the admin role, `users` (users with recorded calls) is filled for admins only |

## Configuration

| Key | Environment variable | Default | Description |
| --- | --- | --- | --- |
| `llm.usage.retention-days` | `LLM_USAGE_RETENTION_DAYS` | `730` | Days for which the records are kept; `0` keeps all. Set by core. |
