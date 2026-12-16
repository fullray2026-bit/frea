-- Run only on the frea production project. Each invocation gets a single-use ticket.
create table private.frea_atm_cursor (
 singleton boolean primary key default true check (singleton),
 ticket uuid, expires_at timestamptz, last_id bigint not null default 0,
 request_id bigint, claimed_at timestamptz
);
revoke all on private.frea_atm_cursor from public, anon, authenticated;
insert into private.frea_atm_cursor(singleton) values(true);

create function private.frea_schedule_atm() returns bigint
language plpgsql security invoker set search_path='' as $$
declare token uuid := gen_random_uuid(); rid bigint;
begin
 select net.http_post(
  url := 'https://ixxatlyckbtihlnmlqnw.supabase.co/functions/v1/payuni/reconcile',
  headers := jsonb_build_object('Content-Type','application/json','X-ATM-Ticket',token),
  body := '{}'::jsonb, timeout_milliseconds := 60000
 ) into rid;
 update private.frea_atm_cursor set ticket=token, expires_at=now()+interval '90 seconds', request_id=rid where singleton;
 return rid;
end $$;
revoke all on function private.frea_schedule_atm() from public,anon,authenticated;

create function public.frea_claim_atm_batch(p_ticket uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare cursor_id bigint; next_id bigint; refs jsonb;
begin
 update private.frea_atm_cursor set ticket=null,claimed_at=now()
 where singleton and ticket=p_ticket and expires_at>now() returning last_id into cursor_id;
 if not found then return null; end if;
 with batch as (
  select id,payuni_ref from public.orders
  where status='pending_payment' and currency='TWD' and total_amount>0
    and payuni_ref ~ '^FR[A-F0-9]{22}$' and payuni_trade_no is null
    and payuni_paid_at is null and payment_proof_path is null
  order by (id<=cursor_id),id limit 20
 )
 select coalesce(jsonb_agg(payuni_ref order by (id<=cursor_id),id),'[]'::jsonb),
        (array_agg(id order by (id<=cursor_id) desc,id desc))[1]
 into refs,next_id from batch;
 update private.frea_atm_cursor set last_id=coalesce(next_id,0) where singleton;
 return refs;
end $$;
revoke all on function public.frea_claim_atm_batch(uuid) from public,anon,authenticated;
grant execute on function public.frea_claim_atm_batch(uuid) to service_role;
select cron.schedule('frea-payuni-atm-reconcile','*/5 * * * *','select private.frea_schedule_atm()');