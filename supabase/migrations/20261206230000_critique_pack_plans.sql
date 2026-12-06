alter table public.credit_plans
  add column if not exists stripe_price_id text;

alter table public.credit_ledger
  add column if not exists unit_price_pence integer;

comment on column public.credit_plans.stripe_price_id is
  'Stripe Price id for one-off critique packs. Test ids until Alan swaps in live.';

create unique index if not exists credit_ledger_pack_purchase_source_uniq
  on public.credit_ledger (source_ref)
  where reason = 'pack_purchase' and source_ref is not null;

insert into public.credit_plans (
  plan_key, credits, price_pence, expiry_days, expiry_rule, credits_per_month, active
) values
  ('critique_pack_5', 5, 1200, 365, 'calendar_12_months', null, true),
  ('critique_pack_12', 12, 2500, 365, 'calendar_12_months', null, true),
  ('critique_pack_25', 25, 4500, 365, 'calendar_12_months', null, true)
on conflict (plan_key) do update set
  credits = excluded.credits,
  price_pence = excluded.price_pence,
  expiry_days = excluded.expiry_days,
  expiry_rule = excluded.expiry_rule,
  active = true;

drop function if exists public.credit_spend_for_critique(uuid, text, text);

create function public.credit_spend_for_critique(
  p_account_id uuid,
  p_critique_id text,
  p_created_by text default 'system',
  p_allow_packs boolean default true
)
returns jsonb
language plpgsql
as $function$
declare
  v_existing uuid;
  v_grant record;
  v_spent int;
  v_row public.credit_ledger;
  v_bal int;
begin
  perform 1 from public.credit_accounts where id = p_account_id for update;

  select id into v_existing
  from public.credit_ledger
  where reason = 'critique_used' and source_ref = p_critique_id
  limit 1;
  if v_existing is not null then
    return jsonb_build_object('skipped', true, 'reason', 'already_spent');
  end if;

  select coalesce(public.credit_balance(p_account_id), 0) into v_bal;
  if v_bal < 1 then
    raise exception 'NO_CREDITS' using errcode = 'P0001';
  end if;

  for v_grant in
    select g.*
    from public.credit_ledger g
    where g.account_id = p_account_id
      and g.delta > 0
      and (g.expires_at is null or g.expires_at > now())
      and (p_allow_packs or g.reason is distinct from 'pack_purchase')
    order by g.expires_at nulls last, g.created_at
  loop
    select coalesce(sum(abs(s.delta)), 0)::int into v_spent
    from public.credit_ledger s
    where s.grant_id = v_grant.id and s.reason = 'critique_used';
    if v_spent < v_grant.delta then
      insert into public.credit_ledger (
        account_id, delta, reason, source_ref, grant_id, expires_at, created_by, note
      ) values (
        p_account_id, -1, 'critique_used', p_critique_id, v_grant.id,
        v_grant.expires_at, p_created_by, 'critique ' || p_critique_id
      )
      returning * into v_row;

      return jsonb_build_object(
        'spent', true,
        'ledger_id', v_row.id,
        'grant_id', v_grant.id,
        'balance', public.credit_balance(p_account_id)
      );
    end if;
  end loop;

  raise exception 'NO_CREDITS' using errcode = 'P0001';
end;
$function$;
