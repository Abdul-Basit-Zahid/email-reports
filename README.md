# Email Reports for Any Actor

Get any scraper's results **in your inbox as a clean report**: a summary, a readable table with links and images, and the full results attached as **CSV, Excel or JSON**. Set it to send **only new results** since the last email, add **filters** like `price < 100`, and it stays quiet when nothing changed. Works after any Apify Actor, with **no email setup required**.

**What you get**

- 📬 **A real report, not a raw dump:** the subject says how many new results there are, the email shows a tidy table (clickable links, product thumbnails), and the attachment has everything.
- 🆕 **Only new results:** remembers what it already sent, so a daily scraper emails you only what's new, such as new listings, new jobs or new leads.
- 🔎 **Filters:** `price < 100`, `rating >= 4.5`, `title contains laptop`, `email is not empty`, `address/city = Paris`.
- 🤫 **Quiet when nothing is new:** when nothing new matches, no email is sent and **you're not charged**.
- 📎 **CSV, Excel (.xlsx) or JSON** attachments, safe to open: values are never run as spreadsheet formulas.
- 🔌 **Works after any Actor:** connect it as an integration and every successful scraper run sends you a report.
- ✉️ **Two ways to send:** Apify's built-in mailer with **no setup**, or your own SMTP server (Gmail, Outlook, Brevo, Mailgun...) to choose the sender and send to anyone.

## How much does it cost?

Pay-per-event pricing: a small fee per run plus a fee per **email sent**. Runs where nothing new matched send no email and incur only the run start fee. See the **Pricing** tab.

With the **Apify mailer**, sending happens in a second, short run of Apify's **Send Email** Actor in your account, and Apify may bill that run's small platform usage to you. With your own SMTP server there's no second run.

## Quick start

1. **Send to:** your email address.
2. **Dataset:** pick the results to email. For automatic reports, see the integration steps below.
3. Optional: **Fields that identify a result** (for example `url`) and **Filters**.
4. Run it. Check the run's **Email preview** output to see exactly what was sent.

**Just looking?** Run the example input as it is. While **Send to** is an example address such as `you@example.com` and no data is chosen, the Actor builds a preview from sample data. It sends nothing and doesn't charge the report fee.

### Get a report after every scraper run (recommended)

Open your scraper (for example **Google Maps Scraper**) → **Integrations** → **Connect Actor or Task** → choose **Email Reports** → fill in **Send to**, and optionally filters. Open the **JSON** tab of the integration and add `"datasetId": "{{resource.defaultDatasetId}}"`. The Dataset drop-down can't take this text, and without this line the run isn't allowed to read the results. Combined with a **Schedule** on the scraper, you get a daily email with only what's new.

## Input example

```json
{
    "to": "you@example.com",
    "reportName": "Cheap gadgets",
    "onlyNew": true,
    "keyFields": ["url"],
    "filters": ["price < 100", "rating >= 4"],
    "attachment": "xlsx"
}
```

## Sending options

| | Apify mailer (default) | Your own SMTP |
|---|---|---|
| Setup | None | Host, port, user, password, from address |
| Recipients | Apify free plan: **only your own Apify account email**. Paid plans: up to 20 recipients | Up to 20 per report |
| Sender | Apify's address | Your address |

## Rules for sending

- Send reports only to **yourself, your team or people who asked for them**.
- **No marketing, promotional or unsolicited email**, with either sending option. Apify's mailer bans users who send it.
- Each report can go to **at most 20 addresses** (To, CC and BCC together).
- You're responsible for the data you put in a report, including any personal data.

**Gmail:** host `smtp.gmail.com`, port `587`, your Gmail address as username, and an **App Password** (Google Account → Security → App passwords) as the password. Your normal password won't work.

## Output

The run's dataset has one summary row:

```json
{
    "sent": true,
    "recipients": "you@example.com",
    "subject": "2 new results: Cheap gadgets",
    "itemsRead": 4,
    "itemsMatched": 2,
    "itemsReported": 2,
    "attachment": "Cheap-gadgets-2026-11-26.xlsx",
    "via": "smtp"
}
```

The key-value store has `email-preview.html`, an exact copy of the email.

## FAQ

**How does "only new" decide what's new?**
Each result gets an identity from **Fields that identify a result** (for example `url`). Results already sent under the same **Report name** are skipped. Leave the fields empty to compare whole results, so a changed price counts as new. Use different report names for separate reports.

**What if a run restarts?**
If the email had already gone out, a restarted or resurrected run doesn't send it again or charge for it again. With the Apify mailer, a run that restarts while sending checks that same send first. With your own SMTP server, a run cut off in the middle of sending can't tell whether the server accepted the email, so it sends it again. For a new report, start a new run.

**Very large results?**
The email shows the first rows (25 by default). Attachments up to about 7 MB are included; above that, the email links to the full dataset instead.

**Is it allowed to send newsletters with this?**
No. It's for reports to yourself and your team. Apify's mailer bans promotional or spam use.
