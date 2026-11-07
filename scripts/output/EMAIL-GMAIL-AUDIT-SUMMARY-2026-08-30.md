# Email Gmail delivery audit — 2026-08-30

## Verdict
DB `status=sent` was **not** proof of delivery. Nodemailer invents Message-IDs locally. IMAP audit of Gmail Sent vs every claimed send:

| Metric | Count |
|--------|------:|
| Claimed sent (DB) | 568 |
| Message-ID in Gmail Sent | **53** |
| Phantom (not in Sent) | **515** |

### Phantoms by stage
- day-plus-20: 174
- day-plus-30: 100
- day-minus-1: 87
- day-minus-7: 82
- day-plus-60: 50
- day-plus-7: 17
- paid-quiet*: 5

### Verified by stage
- day-plus-30: 25
- paid-quiet-60: 10
- day-plus-20: 9
- paid-quiet-90: 4
- day-minus-1: 3
- paid-quiet: 2

## Fixes shipped (`d6ac209`)
1. Voided 515 phantoms → `status=failed`, `delivery_status=not_in_gmail_sent`
2. Kept 53 real sends → `delivery_status=gmail_verified`
3. `sendLifecycleMail` now requires Message-ID in Gmail Sent after SMTP 250
4. Admin tiles / members / already-sent / watchdog count **only** `gmail_verified`
5. Watchdog HTML columns: Gmail-verified log vs In Gmail Sent; forced re-run: **all clear**, day-minus-1 3=3

## Current conversion windows (London today)
- day-minus-1 eligible: 2 (both already Gmail-verified this morning)
- day-minus-7 / day-plus-7 eligible: 0
- REWIND +20/+30/+60 show many eligible with 0 verified history — next cron can send for real now that phantoms no longer block `memberAlreadySent`
