# Inference usage

The editor records every request it sends to a language model: who sent it, to which provider and model, whether images or a PDF were sent along, how many tokens the request used and whether it failed. The **Inference usage** page shows these numbers.

## Opening the page

Open the <sl-icon name="person"></sl-icon> user menu and choose <sl-icon name="bar-chart-line"></sl-icon> **Inference usage**. The entry appears once you have used a function that calls a language model, such as the LLM Reviewer or the review of OCR errors. Administrators always see it.

![The Inference usage page of an administrator with "This month" and "All users" selected. A table lists requests, failed requests, images and tokens for three models of KISSKI and Anthropic Claude with a total row; a second table lists the last rate-limit headers of two models, one marked "Shared" and one "Own key"](../images/inference-usage-page.png)

*The usage of all users in the current month, as an administrator sees it.*

## Requests and tokens

Choose the period under **Period**: **This month**, **This year** or **Total**. The table has one row per provider, model and mode:

- **Mode** is **Text** for a prompt alone, **Images** if page images were sent along (the **Images** column counts them), **PDF** if a PDF file was sent along.
- **Failed** counts requests that ended with an error, for example because the rate limit was reached or the model did not answer in time.
- **Prompt tokens**, **Completion tokens** and **Total tokens** are the counts the service reported. Some services report none, and failed requests have none; the note below the table says how many requests have no token counts.

## Rate limits

Many services limit how many requests or tokens a key may use per minute or per day, and send the current state with every answer. The second table shows the last state each service sent, with the time it was received:

- **Shared**: the key the installation provides for everyone. Its limits are the same for every user, so the table shows the state of the models you used in the period, whoever sent the last request.
- **Own key**: the API key you entered yourself (see [Your own API keys](language-models.md#your-own-api-keys)). Its limits are yours alone.

The names of the headers differ between services. Services that send no rate-limit information are not listed.

## For administrators

Administrators can choose a user under **User**, or **All users** for the totals of everyone and the rate-limit information of all keys. Requests made without a logged-in user, for example by background jobs, are listed under the user **(system)**.

The records are deleted after the number of days set in `llm.usage.retention-days` (default 730, `0` keeps all records; see [Application configuration](app-config.md#llmusageretention-days)).
