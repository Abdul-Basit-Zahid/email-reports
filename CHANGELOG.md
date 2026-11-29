# Changelog

## 0.1 (first release)

- Formatted HTML email report with summary, table (links, image thumbnails) and plain-text version.
- CSV, Excel (.xlsx) or JSON attachment; values are never run as spreadsheet formulas.
- "Only new results" memory per report name, saved only after a successful send.
- Filters: <, >, <=, >=, =, !=, contains, not contains, is empty, is not empty, nested fields.
- No email and no email charge when nothing new matches (optional heartbeat mode).
- Send with Apify's built-in mailer (no setup) or your own SMTP server.
- Works as an integration after any Actor; links to the triggering run and dataset.
- Running the untouched example input now shows a preview from sample data: nothing is sent and the report fee isn't charged.
- At most 20 recipients per report with either sending option; rules against marketing and unsolicited email.
- Integration steps now pass the dataset through the Dataset field, which grants read access under limited permissions.
- Empty values are left out of results, so they pass Apify's dataset check.
- If a run isn't allowed to read a dataset, the error now says how to fix it. Integration steps point to the JSON tab.
- A restarted or resurrected run no longer sends or charges for the same email twice. Maximum memory is now 2 GB.
- Fixed: a filter like "shop = A" also matched other words, because words without digits were compared as the number 0.
