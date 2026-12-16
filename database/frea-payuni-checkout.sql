alter table public.orders add column if not exists payuni_ref text unique, add column if not exists payuni_trade_no text unique, add column if not exists payuni_method text, add column if not exists payuni_paid_at timestamptz,add column if not exists payuni_request uuid unique;
create or replace function public.frea_payuni_begin(p_user uuid,p_request uuid,p_number text,p_ref text,p_amount integer,p_shipping jsonb,p_items jsonb)
returns void language plpgsql security invoker set search_path='' as $$
declare oid bigint;
begin
insert into public.orders(user_id,order_number,status,currency,total_amount,recipient_name,recipient_phone,postal_code,shipping_address,payuni_ref,payuni_request)
values(p_user,p_number,'pending_payment','TWD',p_amount,p_shipping->>'recipientName',p_shipping->>'recipientPhone',p_shipping->>'postalCode',p_shipping->>'address',p_ref,p_request) returning id into oid;
insert into public.order_items(order_id,product_name,specification,quantity,unit_price,item_type)
select oid,x.name,x.specification,x.quantity,x.price,coalesce(x.kind,'product') from jsonb_to_recordset(p_items) as x(name text,specification text,quantity int,price int,kind text);
if (select sum(quantity::bigint*unit_price) from public.order_items where order_id=oid) is distinct from p_amount::bigint or p_amount<=0 then raise exception 'amount mismatch';end if;
end $$;
revoke all on function public.frea_payuni_begin(uuid,uuid,text,text,integer,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.frea_payuni_begin(uuid,uuid,text,text,integer,jsonb,jsonb) to service_role;