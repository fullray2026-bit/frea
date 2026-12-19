create table private.frea_payuni_groups (
 ref text primary key check(ref ~ '^FG[A-F0-9]{22}$'),
 owner_id uuid not null, amount integer not null check(amount>0),
 items jsonb not null, trade_no text unique, created_at timestamptz not null default now(), paid_at timestamptz
);
revoke all on private.frea_payuni_groups from public,anon,authenticated;
alter table public.orders add column payuni_group_ref text references private.frea_payuni_groups(ref),
 add column payuni_group_trade_no text,
 add constraint frea_payment_exclusive check(payuni_group_ref is null or (payuni_ref is null and payuni_trade_no is null));
create index orders_atm_group_idx on public.orders(payuni_group_ref) where payuni_group_ref is not null;

create function public.frea_atm_group_begin(p_owner uuid,p_numbers text[],p_amount integer,p_ref text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare snap jsonb; n int; amt bigint; existing text; grouped int;
begin
 if coalesce(cardinality(p_numbers),0)<2 or p_amount is null then raise exception 'Invalid selection'; end if;
 select count(*),sum(total_amount),min(payuni_group_ref),count(payuni_group_ref),
 jsonb_agg(jsonb_build_array(id,order_number,total_amount) order by id)
 into n,amt,existing,grouped,snap from (
   select id,order_number,total_amount,payuni_group_ref from public.orders
   where user_id=p_owner and order_number=any(p_numbers) and currency='TWD' and total_amount>0
   and status='pending_payment' and payuni_ref is null and payuni_trade_no is null
   and payuni_paid_at is null and payment_proof_path is null order by id for update
 ) t;
 if n<>cardinality(p_numbers) or amt<>p_amount then raise exception 'Stale selection'; end if;
 if grouped>0 then
   if grouped<>n or not exists(select 1 from private.frea_payuni_groups where ref=existing and items=snap and owner_id=p_owner and amount=amt and paid_at is null)
   then raise exception 'Payment already started'; end if;
   p_ref:=existing;
 else
   insert into private.frea_payuni_groups(ref,owner_id,amount,items) values(p_ref,p_owner,amt,snap);
   update public.orders set payuni_group_ref=p_ref where user_id=p_owner and order_number=any(p_numbers);
 end if;
 return jsonb_build_object('ref',p_ref,'amount',amt);
end $$;
create function public.frea_atm_group_paid(p_ref text,p_amount integer,p_trade text)
returns boolean language plpgsql security definer set search_path='' as $$
declare g private.frea_payuni_groups; snap jsonb; amt bigint; n integer;
begin
 select * into g from private.frea_payuni_groups where ref=p_ref and amount=p_amount for update;
 if not found or coalesce(p_trade,'')='' then return false; end if;
 if g.paid_at is not null then return g.trade_no=p_trade; end if;
 if exists(select 1 from public.orders where payuni_trade_no=p_trade) then return false; end if;
 select sum(total_amount),jsonb_agg(jsonb_build_array(id,order_number,total_amount) order by id) into amt,snap from (
  select id,order_number,total_amount from public.orders where payuni_group_ref=p_ref and user_id=g.owner_id
  and status='pending_payment' and currency='TWD' and payuni_paid_at is null and payment_proof_path is null
  order by id for update
 ) t;
 if snap is distinct from g.items or amt<>g.amount then return false; end if;
 update private.frea_payuni_groups set paid_at=now(),trade_no=p_trade where ref=p_ref;
 update public.orders set status='paid',payuni_group_trade_no=p_trade,payuni_paid_at=now(),payuni_method='ATM 合併付款'
 where payuni_group_ref=p_ref;
 get diagnostics n=row_count;
 if n<>jsonb_array_length(g.items) then raise exception 'Group changed'; end if;
 return true;
end $$;
revoke all on function public.frea_atm_group_begin(uuid,text[],integer,text),public.frea_atm_group_paid(text,integer,text) from public,anon,authenticated;
grant execute on function public.frea_atm_group_begin(uuid,text[],integer,text),public.frea_atm_group_paid(text,integer,text) to service_role;
create or replace function public.frea_claim_atm_batch(p_ticket uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare cursor_id bigint; next_id bigint; refs jsonb;
begin
 update private.frea_atm_cursor set ticket=null,claimed_at=now()
 where singleton and ticket=p_ticket and expires_at>now() returning last_id into cursor_id;
 if not found then return null; end if;
 with batch as (
  select min(id) as id,coalesce(payuni_ref,payuni_group_ref) as payuni_ref from public.orders
  where status='pending_payment' and currency='TWD' and total_amount>0
    and coalesce(payuni_ref,payuni_group_ref) ~ '^F[RG][A-F0-9]{22}$' and payuni_trade_no is null
    and payuni_paid_at is null and payment_proof_path is null
  group by coalesce(payuni_ref,payuni_group_ref) order by (min(id)<=cursor_id),min(id) limit 20
 )
 select coalesce(jsonb_agg(payuni_ref order by (id<=cursor_id),id),'[]'::jsonb),
        (array_agg(id order by (id<=cursor_id) desc,id desc))[1]
 into refs,next_id from batch;
 update private.frea_atm_cursor set last_id=coalesce(next_id,0) where singleton;
 return refs;
end $$;
revoke all on function public.frea_claim_atm_batch(uuid) from public,anon,authenticated;
grant execute on function public.frea_claim_atm_batch(uuid) to service_role;
