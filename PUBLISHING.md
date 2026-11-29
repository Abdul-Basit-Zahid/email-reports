# Publishing checklist: Email Reports

28 Nov: build 0.1.5 uploaded privately with the filter fix (`shop = A` also matched other words). 18 local tests pass. On Apify the untouched example made a preview and sent nothing. No real email was sent on 0.1.5.

No third-party account or paid service is needed. Sending uses Apify's free `apify/send-mail` Actor by default, or the user's own SMTP server. Cost to you: **$0 upfront**.

## 1. Upload to Apify

```powershell
apify login
```

```powershell
apify push
```

## 2. Check it on the platform (free plan credit)

1. Run it with **Send to** = the email address of your own Apify account (the free plan's mailer only sends there) and **Dataset** = any dataset you have. You should receive the report email.
2. This is the one path that could not be tested locally: calling `apify/send-mail` needs the platform. Everything else (filters, only-new memory, CSV/Excel/JSON, SMTP sending, integration input) was tested end to end on this PC.
3. Test it as an integration: on any Actor you've run → **Integrations → Connect Actor or Task** → Email Reports, set Dataset to `{{resource.defaultDatasetId}}`, and run the source Actor. Check for "insufficient permissions" errors.
4. **Settings → Actor permissions:** keep **Limited permissions** (it only reads the chosen dataset and its own memory store, and calls `apify/send-mail`).
5. **Settings → Integrations** prefill `{ "datasetId": "{{resource.defaultDatasetId}}", "onlyNew": true }`.
6. Run the untouched default input once: it should succeed with a **preview** row and send nothing. Apify's daily test uses this input.

## 3. Publish and price (pay per event)

| Event name (exact) | Title | Suggested price |
|---|---|---|
| `apify-actor-start` | Keep Apify's default synthetic start event | default |
| `email-sent` | Sent email report | **$0.01** per email |

Set the minimum run limit to **$0.02**: with $0.01, the start fee leaves too little to pay for the $0.01 email, and the run refuses to send.

Runs with nothing new send no email and aren't charged the `email-sent` event.

### Margin

A run uses 512 MB for about 3–10 s (≈ 0.001 compute units ≈ $0.0002). With the Apify mailer, the user's account also pays `apify/send-mail`'s tiny usage. At $0.01 per email you keep ≈ $0.0078 per email after Apify's 20% share and costs (~78%). A user with one daily scheduled report brings ≈ $0.30 a month; agencies with many reports bring more.

## Tested locally

- 9 automated tests: flattening, filters (`<`, `>=`, `contains`, `is empty`, nested fields), stable "already sent" identities, CSV quoting and formula-injection protection, Excel output (values never formulas), HTML escaping, a real SMTP send (decoded: subject, from, cc, reply-to, HTML, text, attachment bytes), and a clear error on a wrong SMTP password.
- Full runs through `apify run`: three scheduled-style runs (2 new → email; same data → no email, not charged; 1 new cheap item → email with only that item); Excel attachment opened and checked; integration input (`payload.resource.defaultDatasetId`) with run and dataset links in the email.
- Tested on Apify (27 Nov): one real report sent through apify/send-mail under limited permissions (the mailer's own run cost $0.0002). A link from another Actor worked with the datasetId placeholder. New links default to 4 GB of memory; the Actor needs only 512 MB.

## Second pre-publish pass, 27 Nov (build 0.1.4, still private, price NOT saved)

- Fixed: a restarted or resurrected run repeated finished work (and could charge for it again).
- Saved on Apify: a real API example input, the integration auto-fill `{"datasetId": "{{resource.defaultDatasetId}}"}`, and sensible default memory. A real triggered run through a saved link was not retested.
- Icon drawn in `store-assets/`, not uploaded.
- Event titles below are chosen to read well when Apify adds an "s".
- Remove Apify's automatic **Result** charge (`apify-default-dataset-item`) when pricing.
- 17 tests pass. On Apify: the example input shows a preview and sends nothing (4 s, 0.0005 CU).
- Default memory 512 MB (was saved as 4 GB), maximum 2 GB.
- The changed Apify mailer path **passed on Apify** later on 27 Nov: one approved test report with a CSV to the account's own address (17 s, $0.00008; the Send Email run $0.00024). Resurrecting the finished run sent no second email. A restart in the middle of sending was tested only locally.
- Still needed: ask Apify whether using apify/send-mail counts as reselling.
