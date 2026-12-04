# Photo Critique credits ledger

Replaces `academy_config.photo_critique_monthly_limit` counter (kept readable; unused).

## Tables

- `credit_accounts` — one per Memberstack id (email nullable for future packs)
- `credit_ledger` — append-only (`monthly_allowance`, `critique_used`, `admin_grant`, `promo`, …)
- `credit_plans` — `academy_member_default` = 5 / month, `month_end` expiry

## Functions

- `credit_balance(account_id)` — sum of unexpired deltas
- `credit_lock_account(account_id)` — `FOR UPDATE`
- `credit_spend_for_critique(account_id, critique_id)` — atomic spend, soonest-expiring grant first

## App

- Grant on first use each Europe/London month (idempotent)
- Assert credit before Opus (`run` / `choose-intention`)
- Deduct only when status → `complete` (failed / Try again / Route B suggestions do not spend)
- Admin UI: `/academy/admin/credits` (API: `/api/pc-admin-credits` — top-level, avoids photo-critique/[id] catch-all)
