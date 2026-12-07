create unique index if not exists credit_ledger_promo_source_uniq
  on public.credit_ledger (account_id, source_ref)
  where reason = 'promo' and source_ref is not null;
