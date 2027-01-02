-- Record 2 Jan 2027 Anthropic auto-reload. Unique receipt_no prevents duplicates.
-- No new columns.

insert into api_topups (paid_on, receipt_no, credit_usd, vat_usd, total_usd, note)
values ('2027-01-02', '9BF0758D-28322921', 80.17, 16.03, 96.20, 'Anthropic auto-reload')
on conflict (receipt_no) do nothing;
